package com.github.aida0710.sedumnote

import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import androidx.annotation.RequiresApi
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.UnrecoverableKeyException
import java.security.spec.MGF1ParameterSpec
import java.security.spec.X509EncodedKeySpec
import javax.crypto.Cipher
import javax.crypto.spec.OAEPParameterSpec
import javax.crypto.spec.PSource

private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
private const val KEY_ALIAS = "biometric-unlock"
private const val KEY_SIZE_BITS = 3072
private const val CIPHER_TRANSFORMATION = "RSA/ECB/OAEPWithSHA-256AndMGF1Padding"
// Keystore は、MGF1 のハッシュに SHA-1 を使う（Android 14 より前は、ほかを選べない）。包む側も同じ値にしないと開けない。
private val OAEP_PARAMETERS = OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA1, PSource.PSpecified.DEFAULT)

// 生体認証でのロック解除に使う、Android Keystore の RSA のキーの組。
//
// 秘密鍵は Keystore の外に出ず、開くたびに、強い生体認証（指紋など。端末の PIN では代えられない）が要る。
// 公開鍵で包むのには認証が要らないので、スペースがいくつあっても、あとから足しても、認証を重ねて求めずに済む。
// 端末に指紋などを新しく登録すると、Keystore が秘密鍵を使えなくする（あとから登録した人が開けないように）。
@RequiresApi(Build.VERSION_CODES.R)
class BiometricKeyPair {
  enum class State { ABSENT, USABLE, INVALIDATED }

  private val keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }

  // 前のキーの組があれば置き換える。
  fun create() {
    val specification = KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_DECRYPT)
      .setKeySize(KEY_SIZE_BITS)
      .setDigests(KeyProperties.DIGEST_SHA256)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_OAEP)
      .setUserAuthenticationRequired(true)
      .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
      .setInvalidatedByBiometricEnrollment(true)
      .build()
    KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, KEYSTORE_PROVIDER).run {
      initialize(specification)
      generateKeyPair()
    }
  }

  fun delete() {
    keyStore.deleteEntry(KEY_ALIAS)
  }

  fun state(): State = try {
    if (newUnwrapCipher() == null) State.ABSENT else State.USABLE
  } catch (error: KeyPermanentlyInvalidatedException) {
    State.INVALIDATED
  } catch (error: UnrecoverableKeyException) {
    State.INVALIDATED
  }

  fun wrap(plaintext: ByteArray): ByteArray {
    // Keystore の公開鍵のままでは、OAEP の値を指定して使えないので、ふつうの公開鍵に作り直す。
    val storedKey = keyStore.getCertificate(KEY_ALIAS).publicKey
    val publicKey = KeyFactory.getInstance(storedKey.algorithm).generatePublic(X509EncodedKeySpec(storedKey.encoded))
    return Cipher.getInstance(CIPHER_TRANSFORMATION).run {
      init(Cipher.ENCRYPT_MODE, publicKey, OAEP_PARAMETERS)
      doFinal(plaintext)
    }
  }

  // 包んだものを開く Cipher。生体認証に通るまで doFinal は失敗する。キーの組が無ければ null。
  fun newUnwrapCipher(): Cipher? {
    val privateKey = keyStore.getKey(KEY_ALIAS, null) as PrivateKey? ?: return null
    return Cipher.getInstance(CIPHER_TRANSFORMATION).apply { init(Cipher.DECRYPT_MODE, privateKey, OAEP_PARAMETERS) }
  }
}
