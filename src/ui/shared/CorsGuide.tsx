// 同期先に入れてもらう CORS の設定の案内。Web 版の、最初の画面と設定の同期の欄に出す。
// Web 版はブラウザから同期先へつなぐので、この設定が無いと要求が全部断られ、「接続できません」になる。
// アプリは、アプリの側から送るので CORS の設定が要らず、案内も出さない。

import { isWebDavConfig, type RemoteConfig } from "../../core/remote/remoteConfig";
import { translate } from "../i18n/translate";
import { isRunningInTauri } from "../platform/runtime";
import { corsRuleJson, webDavCorsHeaders } from "../settings/corsRule";
import { DisclosureChevron } from "./DisclosureChevron";

export function CorsGuide({ remoteConfig }: { remoteConfig: RemoteConfig }) {
  if (isRunningInTauri()) {
    return null;
  }
  const isWebDav = isWebDavConfig(remoteConfig);
  const corsSettings = isWebDav ? headerLines(webDavCorsHeaders(window.location.origin)) : corsRuleJson(window.location.origin);
  return (
    <details className="cors-guide">
      <summary><DisclosureChevron />{translate("settings.corsTitle")}</summary>
      <p>{translate(isWebDav ? "settings.corsDescriptionWebDav" : "settings.corsDescription")}</p>
      <pre>{corsSettings}</pre>
      <div><button type="button" className="secondary-button" onClick={() => void navigator.clipboard.writeText(corsSettings)}>{translate("settings.corsCopy")}</button></div>
    </details>
  );
}

function headerLines(headers: Record<string, string>): string {
  return Object.entries(headers).map(([name, value]) => `${name}: ${value}`).join("\n");
}
