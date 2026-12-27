// 数を入力して「保存」（か Enter）で決める設定の行。打っている途中の値では決めない
// （「365」と打つ途中の「3」や、ポート番号の打ちかけで、設定が動かないように）。

import { useState } from "react";
import { translate } from "../i18n/translate";
import { isImeKeyEvent } from "../shared/imeKeyEvent";
import { FieldError, fieldErrorAttributes } from "../shared/FieldError";
import { SettingRow } from "./SettingRow";

type SettingNumberRowProps = {
  controlId: string;
  label: string;
  hint: string;
  // 今の設定の値。
  value: number;
  range: { minimum: number; maximum: number };
  invalidMessage: string;
  onSave: (value: number) => void;
};

export function SettingNumberRow({ controlId, label, hint, value, range, invalidMessage, onSave }: SettingNumberRowProps) {
  // 入力の途中（空や範囲の外）も表示できるよう、文字のまま持つ。
  const [text, setText] = useState(String(value));
  const typed = Number(text);
  const isValid = Number.isInteger(typed) && typed >= range.minimum && typed <= range.maximum;
  const problem = isValid ? null : invalidMessage;
  const save = () => {
    if (isValid && typed !== value) {
      onSave(typed);
    }
  };
  const saveOnEnter = (event: React.KeyboardEvent) => {
    if (event.key === "Enter" && !isImeKeyEvent(event.nativeEvent)) {
      // 確かめのダイアログが開くと、フォーカスはその決めるボタンへ移る。既定の動作を止めないと、ブラウザはこの Enter の続きを
      // そのボタンへ送り、確かめる前に決めたことになる。
      event.preventDefault();
      save();
    }
  };
  return (
    <>
      <SettingRow controlId={controlId} label={label} hint={hint}>
        {(control) => (
          <span className="setting-inline-save">
            <input {...control} {...fieldErrorAttributes(control.id, problem, control["aria-describedby"])} type="number" inputMode="numeric" min={range.minimum} max={range.maximum}
              value={text} onChange={(event) => setText(event.target.value)} onKeyDown={saveOnEnter} />
            <button type="button" className="secondary-button" disabled={!isValid || typed === value} onClick={save}>{translate("common.save")}</button>
          </span>
        )}
      </SettingRow>
      <FieldError fieldId={controlId} message={problem} />
    </>
  );
}
