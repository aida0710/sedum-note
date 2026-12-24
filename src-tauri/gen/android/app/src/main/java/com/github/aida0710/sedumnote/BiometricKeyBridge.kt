package com.github.aida0710.sedumnote

import android.app.Activity
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG
import android.hardware.biometrics.BiometricPrompt
import android.net.Uri
import android.os.Build
import android.os.CancellationSignal
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.util.Base64
import android.webkit.WebView
import androidx.annotation.RequiresApi
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.security.UnrecoverableKeyException
import java.util.concurrent.Executors
import javax.crypto.Cipher
import org.json.JSONObject

// 画面（WebView）から、生体認証で守ったキーの窓口を呼ぶときの名前。src/ui/platform/biometricKey.ts と揃える。
private const val BIOMETRIC_KEY_BRIDGE_NAME = "SedumNoteBiometricKey"
// アプリの画面の origin（Tauri が Android で使うもの）。
private const val APP_ORIGIN = "http://tauri.localhost"

// 失敗の種類。src/ui/platform/biometricKey.ts の BiometricKeyFailure と揃える。
private const val FAILURE_CANCELED = "canceled"
private const val FAILURE_LOCKED_OUT = "lockedOut"
private const val FAILURE_KEY_UNUSABLE = "keyUnusable"
private const val FAILURE_OTHER = "failed"

// 生体認証で守ったキー（BiometricKeyPair）で、画面から受け取ったバイト列を包む・開く窓口。
//
// ほかの窓口のような JavascriptInterface は、本文に埋め込んだ外のページ（iframe）からも呼べる。ここは開いた
// マスターキーを返すので、アプリの画面の origin の、いちばん外のページだけが使える WebMessageListener にする。
// 1 つの頼みに、必ず 1 回だけ返事をする。頼みと返事は JSON で、requestId で結び付ける。
class BiometricKeyBridge(private val activity: Activity) : WebViewCompat.WebMessageListener {
  // キーの組を作るのには数秒かかることがあるので、画面のスレッドでは動かさない。
  private val keyOperations = Executors.newSingleThreadExecutor()

  // この WebView が WebMessageListener を持たなければ（古い WebView）、窓口を置かない。画面は、生体認証の設定を出さない。
  fun attachTo(webView: WebView) {
    if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
      WebViewCompat.addWebMessageListener(webView, BIOMETRIC_KEY_BRIDGE_NAME, setOf(APP_ORIGIN), this)
    }
  }

  override fun onPostMessage(view: WebView, message: WebMessageCompat, sourceOrigin: Uri, isMainFrame: Boolean, replyProxy: JavaScriptReplyProxy) {
    if (!isMainFrame) {
      return
    }
    val request = JSONObject(message.data ?: return)
    val reply = Reply(replyProxy, request.getString("requestId"))
    keyOperations.execute {
      try {
        answer(request, reply)
      } catch (error: KeyPermanentlyInvalidatedException) {
        reply.fail(FAILURE_KEY_UNUSABLE)
      } catch (error: UnrecoverableKeyException) {
        reply.fail(FAILURE_KEY_UNUSABLE)
      } catch (error: Exception) {
        reply.fail(FAILURE_OTHER, error)
      }
    }
  }

  private fun answer(request: JSONObject, reply: Reply) {
    val command = request.getString("command")
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
      // 認証の種類を「強い生体認証だけ」に決められるのは Android 11 から。
      if (command == "readStatus") {
        reply.succeed(JSONObject().put("authentication", "unsupported").put("key", "absent"))
      } else {
        reply.fail(FAILURE_OTHER)
      }
      return
    }
    val keyPair = BiometricKeyPair()
    when (command) {
      "readStatus" -> reply.succeed(JSONObject().put("authentication", authenticationSupport()).put("key", keyPair.state().name.lowercase()))
      "createKey" -> {
        keyPair.create()
        reply.succeed()
      }
      "deleteKey" -> {
        keyPair.delete()
        reply.succeed()
      }
      "wrap" -> reply.succeedWithBytes(keyPair.wrap(decodeBase64(request.getString("bytes"))))
      "unwrap" -> {
        val cipher = keyPair.newUnwrapCipher() ?: return reply.fail(FAILURE_KEY_UNUSABLE)
        activity.runOnUiThread { unwrapAfterAuthentication(cipher, request, reply) }
      }
      else -> reply.fail(FAILURE_OTHER)
    }
  }

  @RequiresApi(Build.VERSION_CODES.R)
  private fun authenticationSupport(): String =
    when (activity.getSystemService(BiometricManager::class.java).canAuthenticate(BIOMETRIC_STRONG)) {
      BiometricManager.BIOMETRIC_SUCCESS -> "ready"
      BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "notEnrolled"
      else -> "unsupported"
    }

  // OS の生体認証の画面を出し、通ったら開いて返す。画面の文言は、アプリの言語に合わせて画面側が渡す。
  @RequiresApi(Build.VERSION_CODES.R)
  private fun unwrapAfterAuthentication(cipher: Cipher, request: JSONObject, reply: Reply) {
    val wrapped = decodeBase64(request.getString("bytes"))
    val prompt = BiometricPrompt.Builder(activity)
      .setTitle(request.getString("title"))
      .setNegativeButton(request.getString("cancelLabel"), activity.mainExecutor) { _, _ -> reply.fail(FAILURE_CANCELED) }
      .setAllowedAuthenticators(BIOMETRIC_STRONG)
      .build()
    prompt.authenticate(BiometricPrompt.CryptoObject(cipher), CancellationSignal(), activity.mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
      override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
        try {
          reply.succeedWithBytes(cipher.doFinal(wrapped))
        } catch (error: Exception) {
          reply.fail(FAILURE_OTHER, error)
        }
      }

      // 登録の無い指のときは、認証の画面が出たまま、もう一度待つ（onAuthenticationFailed）。ここへ来るのは、認証の画面が閉じたとき。
      override fun onAuthenticationError(errorCode: Int, message: CharSequence) {
        reply.fail(
          when (errorCode) {
            BiometricPrompt.BIOMETRIC_ERROR_CANCELED, BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED, BiometricPrompt.BIOMETRIC_ERROR_TIMEOUT -> FAILURE_CANCELED
            BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT, BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT_PERMANENT -> FAILURE_LOCKED_OUT
            else -> FAILURE_OTHER
          },
        )
      }
    })
  }

  // 1 つの頼みへの返事。2 回目からは何もしない（取り消しのボタンと認証の終わりが、続けて届くことがある）。
  private inner class Reply(private val replyProxy: JavaScriptReplyProxy, private val requestId: String) {
    private var sent = false

    fun succeed(result: JSONObject = JSONObject()) = send(JSONObject().put("result", result))

    fun succeedWithBytes(bytes: ByteArray) {
      succeed(JSONObject().put("bytes", Base64.encodeToString(bytes, Base64.NO_WRAP)))
      bytes.fill(0)
    }

    fun fail(failure: String, error: Exception? = null) = send(JSONObject().put("failure", failure).put("detail", error?.toString().orEmpty()))

    // JavaScriptReplyProxy は、画面のスレッドで使う決まり。
    private fun send(body: JSONObject) = activity.runOnUiThread {
      if (!sent) {
        sent = true
        replyProxy.postMessage(body.put("requestId", requestId).toString())
      }
    }
  }

  private fun decodeBase64(text: String): ByteArray = Base64.decode(text, Base64.NO_WRAP)
}
