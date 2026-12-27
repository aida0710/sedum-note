// 設定: このデバイスの表示（言語、メモの並び順、本文の文字の組み方、本文の配置の既定（PC だけ）、写真を貼るときの大きさ、タイプライターモード、
// 左の列のメモを仮のタブで開くか（PC だけ）、ウィンドウの位置と大きさを覚えるか（PC のアプリだけ））。

import { NOTE_SORT_ORDERS, type NoteSortOrder } from "../../core/notes/noteQueries";
import { PAGE_ALIGNMENTS, type PageAlignment } from "../../core/notes/noteRecords";
import { REDUCED_IMAGE_MAX_EDGE } from "../editor/reduceImage";
import { type Language } from "../i18n/languageInUse";
import { translate } from "../i18n/translate";
import { isDesktopApp } from "../platform/runtime";
import { IMAGE_ATTACHMENT_CHOICES, type ImageAttachmentChoice, LANGUAGE_CHOICES, type LanguageChoice, updateDevicePreferences, useDevicePreferences } from "../preferences/devicePreferences";
import { EditorTypographySettings } from "./EditorTypographySettings";
import { SettingCheckboxRow, SettingRow } from "./SettingRow";

// 言語の名前は、画面の言語に関わらずその言語で書く（読めない言語に変えても戻せるように）。
const LANGUAGE_NAMES: Record<Language, string> = { ja: "日本語", en: "English" };

type DisplaySectionProps = {
  // PC の組み方にだけある設定（本文の配置の既定、仮のタブ）を出すか。スマホでは本文が画面の幅いっぱいで、メモごとに配置を選ぶ所
  //（メモの「…」）も、タブも無いので出さない。
  showsDesktopLayoutSettings: boolean;
};

export function DisplaySection({ showsDesktopLayoutSettings }: DisplaySectionProps) {
  const preferences = useDevicePreferences();
  return (
    <section className="settings-section">
      <h2>{translate("settings.display")}</h2>
      <SettingRow controlId="display-language" label={translate("settings.language")}>
        {(control) => (
          <select {...control} value={preferences.language} onChange={(event) => updateDevicePreferences({ language: event.target.value as LanguageChoice })}>
            {LANGUAGE_CHOICES.map((choice) => (
              <option key={choice} value={choice}>
                {choice === "system" ? translate("settings.language.system") : LANGUAGE_NAMES[choice]}
              </option>
            ))}
          </select>
        )}
      </SettingRow>
      <SettingRow controlId="display-note-sort-order" label={translate("settings.noteSortOrder")}>
        {(control) => (
          <select {...control} value={preferences.noteSortOrder} onChange={(event) => updateDevicePreferences({ noteSortOrder: event.target.value as NoteSortOrder })}>
            {NOTE_SORT_ORDERS.map((order) => <option key={order} value={order}>{translate(`settings.noteSortOrder.${order}`)}</option>)}
          </select>
        )}
      </SettingRow>
      <EditorTypographySettings />
      {showsDesktopLayoutSettings && (
        <SettingRow controlId="display-page-alignment" label={translate("settings.pageAlignment")} hint={translate("settings.pageAlignmentHint")}>
          {(control) => (
            <select {...control} value={preferences.pageAlignment} onChange={(event) => updateDevicePreferences({ pageAlignment: event.target.value as PageAlignment })}>
              {PAGE_ALIGNMENTS.map((alignment) => <option key={alignment} value={alignment}>{translate(`pageAlignment.${alignment}`)}</option>)}
            </select>
          )}
        </SettingRow>
      )}
      <SettingRow controlId="display-image-attachment" label={translate("settings.imageAttachment")}
        hint={translate("settings.imageAttachmentHint", { edge: REDUCED_IMAGE_MAX_EDGE })}>
        {(control) => (
          <select {...control} value={preferences.imageAttachment} onChange={(event) => updateDevicePreferences({ imageAttachment: event.target.value as ImageAttachmentChoice })}>
            {IMAGE_ATTACHMENT_CHOICES.map((choice) => <option key={choice} value={choice}>{translate(`settings.imageAttachment.${choice}`)}</option>)}
          </select>
        )}
      </SettingRow>
      <SettingCheckboxRow controlId="display-typewriter-mode" label={translate("settings.typewriterMode")} checked={preferences.typewriterMode}
        onChange={(typewriterMode) => updateDevicePreferences({ typewriterMode })} />
      {showsDesktopLayoutSettings && (
        <SettingCheckboxRow controlId="display-preview-tabs" label={translate("settings.previewTabs")} hint={translate("settings.previewTabsHint")}
          checked={preferences.previewTabs} onChange={(previewTabs) => updateDevicePreferences({ previewTabs })} />
      )}
      {isDesktopApp() && (
        <SettingCheckboxRow controlId="display-remember-window-placement" label={translate("settings.rememberWindowPlacement")} hint={translate("settings.rememberWindowPlacementHint")}
          checked={preferences.rememberWindowPlacement} onChange={(rememberWindowPlacement) => updateDevicePreferences({ rememberWindowPlacement })} />
      )}
    </section>
  );
}
