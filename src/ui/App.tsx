// 画面の入口。vault の状態で、初回の設定・ロック解除・メモの画面を出し分ける。

import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { languageInUse } from "./i18n/languageInUse";
import { translate } from "./i18n/translate";
import { useDevicePreferences } from "./preferences/devicePreferences";
import { useLaunchRequests } from "./share/useLaunchRequests";
import { isRunningInTauri } from "./platform/runtime";
import { applyAppearance } from "./theme/applyAppearance";
import { useThemeInUse } from "./theme/themeInUse";
import { UpdateCheckContext, useUpdateCheck } from "./update/useUpdateCheck";
import { SetupScreen } from "./entry/SetupScreen";
import { UnlockScreen } from "./entry/UnlockScreen";
import { DialogProvider } from "./shared/DialogProvider";
import { ToastProvider } from "./shared/ToastProvider";
import { GeneratedSyncKeyDialog } from "./sync/GeneratedSyncKeyDialog";
import { AttachmentReaderContext } from "./editor/attachmentReader";
import { MobileWorkspace } from "./mobile/MobileWorkspace";
import { UnsyncedRecordsContext, useRepositorySnapshot } from "./session/useRepositorySnapshot";
import { useTrashRetention } from "./session/useTrashRetention";
import { useDueReminders } from "./session/useDueReminders";
import { useInactivityLock } from "./session/useInactivityLock";
import { applyResidentAppSetting } from "./platform/residentApp";
import { canStayResident, isDesktopApp } from "./platform/runtime";
import { applyRememberWindowPlacementSetting } from "./platform/windowPlacement";
import { noteIdOfThisWindow, setWindowTitle, spaceIdOfThisWindow } from "./platform/noteWindows";
import { requestPersistentStorage } from "./platform/persistentStorage";
import { CurrentSpaceIdContext } from "./session/currentSpace";
import { useSpaceRegistry } from "./session/spaceRegistry";
import { PassphraseConfirmProvider } from "./session/PassphraseConfirmProvider";
import { useVaultSession, type VaultSession } from "./session/useVaultSession";
import { MOBILE_LAYOUT_QUERY, useMediaQuery } from "./shared/useMediaQuery";
import { DesktopWorkspace } from "./workspace/DesktopWorkspace";
import { useWorkspaceNavigation } from "./workspace/useWorkspaceNavigation";
import { useDiscardTabsOfRemovedRecords } from "./workspace/useDiscardTabsOfRemovedRecords";
import { useDiscardUnwrittenNotes } from "./workspace/useDiscardUnwrittenNotes";
import { useRememberedWorkspaceLayout } from "./workspace/useRememberedWorkspaceLayout";
import type { UnlockedVault } from "../core/vault/vaultSession";
import { applyCustomCss } from "./theme/customCss";
import { AiSettingsContext, useAiSettingsOfVault } from "./ai/aiSettingsAccess";
import { AiChatSessionProvider } from "./ai/aiChatSession";
import { PluginAccessContext, usePluginsOfVault } from "./plugins/pluginAccess";

// MCP は PC 版（デスクトップのアプリ）にだけ同梱する。__INCLUDES_MCP__ はビルドのときに決まる定数なので、
// Web 版と Android のアプリのビルドでは、この読み込みごと取り除かれ、MCP のコードはファイルに入らない。
// 開発サーバーは PC 版として組み立てるが、ブラウザで開いたときは窓口が無いので読み込まない。
const McpGatewayProvider = __INCLUDES_MCP__ && isRunningInTauri() ? lazy(() => import("./mcp/McpGatewayProvider")) : null;
const LockedMcpGateway = __INCLUDES_MCP__ && isRunningInTauri() ? lazy(() => import("./mcp/LockedMcpGateway")) : null;

export function App() {
  // 開くスペース。メモを 1 つだけ開く別のウィンドウは、開いたときのスペースのまま（ほかのウィンドウで切り替えても変わらない）。
  const { spaces, activeSpaceId } = useSpaceRegistry();
  const [windowSpaceId] = useState(spaceIdOfThisWindow);
  // URL のスペースが一覧に無ければ（消したスペースなど）、開いているスペースを使う。
  const spaceId = windowSpaceId !== null && spaces.some((space) => space.id === windowSpaceId) ? windowSpaceId : activeSpaceId;
  // 言語を変えたら、ここから下を描き直して文言を入れ替える。
  const { language, editorTypography, sidebarWidth, stayResident, rememberWindowPlacement } = useDevicePreferences();
  // 常駐の設定は、ロックを解除する前から効かせる（言語を変えたら、アイコンのメニューの文言も入れ替える）。
  useEffect(() => {
    if (canStayResident()) {
      void applyResidentAppSetting({ enabled: stayResident, showLabel: translate("reminders.trayShow"), quitLabel: translate("reminders.trayQuit") });
    }
  }, [stayResident, language]);
  useEffect(() => {
    if (isDesktopApp()) {
      void applyRememberWindowPlacementSetting(rememberWindowPlacement);
    }
  }, [rememberWindowPlacement]);
  useEffect(() => {
    document.documentElement.lang = languageInUse();
  }, [language]);
  const theme = useThemeInUse();
  useEffect(() => applyAppearance({ theme, editorTypography, sidebarWidth }), [theme, editorTypography, sidebarWidth]);
  // スペースを切り替えたら、そのスペースの画面を最初から作り直す（前のスペースのメモを、メモリから手放す）。
  return (
    <DialogProvider>
      <CurrentSpaceIdContext.Provider value={spaceId}><SpaceScreen key={spaceId} spaceId={spaceId} /></CurrentSpaceIdContext.Provider>
    </DialogProvider>
  );
}

function SpaceScreen({ spaceId }: { spaceId: string }) {
  const session = useVaultSession(spaceId);
  // 知らせは、画面の段階（ロック中・解除中など）が変わったら捨てる。ロックの直前に出た「元に戻す」をロックの画面に残すと、
  // ロックで手放したメモの入れ物（復号した本文とマスターキー）を使って書き込めてしまう。
  return <ToastProvider key={session.state.phase}><ScreenForPhase session={session} spaceId={spaceId} /></ToastProvider>;
}

function ScreenForPhase({ session, spaceId }: { session: VaultSession; spaceId: string }) {
  switch (session.state.phase) {
    case "loading":
      return null;
    case "absent":
      return <SetupScreen session={session} spaceId={spaceId} />;
    case "locked":
      return (
        <>
          <UnlockScreen session={session} spaceId={spaceId} />
          {LockedMcpGateway && noteIdOfThisWindow() === null && <Suspense fallback={null}><LockedMcpGateway spaceId={spaceId} /></Suspense>}
        </>
      );
    case "unlocked":
      return <UnlockedApp key={session.state.vault.syncEngine ? "synced" : "local"} session={session} vault={session.state.vault} />;
  }
}

// 同期を設定していなければ、未送信の印は出さない（送る先が無い）。
const NO_UNSYNCED_RECORDS: ReadonlySet<string> = new Set();

function UnlockedApp({ session, vault }: { session: VaultSession; vault: UnlockedVault }) {
  const snapshot = useRepositorySnapshot(vault.repository);
  const { customCss, customCssEnabled } = useDevicePreferences();
  // カスタム CSS は、ロックを解除している間だけ当てる（ロックしたら外す）。
  useEffect(() => {
    applyCustomCss(customCssEnabled ? customCss : "");
    return () => applyCustomCss("");
  }, [customCss, customCssEnabled]);
  // メモを 1 つだけ開く別のウィンドウなら、そのメモの ID。ウィンドウを開いたときに決まり、あとから変わらない。
  const [windowNoteId] = useState(noteIdOfThisWindow);
  const isNoteWindow = windowNoteId !== null;
  const navigation = useWorkspaceNavigation(windowNoteId);
  useDueReminders({ enabled: !isNoteWindow, summaries: snapshot.summaries });
  // メモを開ける状態になってから頼む（許可を尋ねるブラウザで、何のための許可かが分かるように）。答えは待たない。
  useEffect(() => {
    if (!isNoteWindow) {
      void requestPersistentStorage();
    }
  }, [isNoteWindow]);
  // 別のウィンドウの名前は、開いているメモの題にする。
  const windowNoteTitle = windowNoteId === null ? null : vault.repository.note(navigation.activeTab ?? windowNoteId)?.content.title ?? null;
  useEffect(() => {
    if (isNoteWindow) {
      void setWindowTitle(windowNoteTitle || translate("sidebar.untitled"));
    }
  }, [isNoteWindow, windowNoteTitle]);
  const isMobile = useMediaQuery(MOBILE_LAYOUT_QUERY);
  useRememberedWorkspaceLayout({ vault, navigation, enabled: !isNoteWindow && !isMobile });
  useDiscardTabsOfRemovedRecords(vault.repository, navigation);
  useDiscardUnwrittenNotes(vault.repository, navigation);
  useLaunchRequests(vault.repository, navigation.openNote);
  const updateCheck = useUpdateCheck();
  useTrashRetention(vault, session.syncStatus);
  useInactivityLock(() => session.lock("inactivity"));
  const aiSettings = useAiSettingsOfVault(vault);
  const plugins = usePluginsOfVault(vault);
  // 添付を読む関数は、vault が変わらない限り同じものを渡す。メモを保存するたびにこの画面は描き直されるので、そのたびに
  // 作り直すと、本文の写真・PDF・音声が毎回復号し直され、読み込み直される。
  const readAttachment = useMemo(() => vault.repository.readAttachment.bind(vault.repository), [vault.repository]);
  const props = { session, vault, snapshot, navigation, isNoteWindow };
  const workspace = (
    <>
      {isMobile ? <MobileWorkspace {...props} /> : <DesktopWorkspace {...props} />}
      {session.generatedSyncKey !== null && <GeneratedSyncKeyDialog syncKey={session.generatedSyncKey} onClose={session.dismissGeneratedSyncKey} />}
    </>
  );
  return (
    <AttachmentReaderContext.Provider value={readAttachment}>
      <UnsyncedRecordsContext.Provider value={vault.syncEngine ? snapshot.unsyncedIds : NO_UNSYNCED_RECORDS}>
        <UpdateCheckContext.Provider value={updateCheck}>
          <AiSettingsContext.Provider value={aiSettings}>
          <AiChatSessionProvider vault={vault}>
          <PluginAccessContext.Provider value={plugins}>
          <PassphraseConfirmProvider verifyPassphrase={session.verifyPassphrase}>
          {/* MCP の窓口は、最初のウィンドウだけが開く（別のウィンドウが同じポートを取り合わない）。 */}
          {McpGatewayProvider && !isNoteWindow
            ? <Suspense fallback={null}><McpGatewayProvider vault={vault}>{workspace}</McpGatewayProvider></Suspense>
            : workspace}
          </PassphraseConfirmProvider>
          </PluginAccessContext.Provider>
          </AiChatSessionProvider>
          </AiSettingsContext.Provider>
        </UpdateCheckContext.Provider>
      </UnsyncedRecordsContext.Provider>
    </AttachmentReaderContext.Provider>
  );
}
