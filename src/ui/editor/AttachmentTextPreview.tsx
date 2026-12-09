// 添付した文字のファイル（テキスト、CSV、JSON、ログなど）の中身を、メモの中で読むプレビュー。
// 文字のまま出す（HTML は描画せず、CSV も表にしない）。大きなファイルは先頭だけを出す（textPreview.ts）。

import { useContext, useEffect, useState } from "react";
import { translate } from "../i18n/translate";
import { formatByteSize } from "../shared/formatByteSize";
import { AttachmentReaderContext, type AttachmentUnavailableReason } from "./attachmentReader";
import { AttachmentUnavailable } from "./AttachmentUnavailable";
import { decodeTextPreview, MAX_TEXT_PREVIEW_BYTES, type TextPreview } from "./textPreview";

type PreviewState = { state: "loading" } | { state: "ready"; preview: TextPreview } | { state: "unavailable"; reason: AttachmentUnavailableReason };

export function AttachmentTextPreview({ attachmentId }: { attachmentId: string }) {
  const readAttachment = useContext(AttachmentReaderContext);
  const [previewState, setPreviewState] = useState<PreviewState>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setPreviewState({ state: "loading" });
    readAttachment(attachmentId)
      .then((bytes): PreviewState => (bytes === null ? { state: "unavailable", reason: "notDelivered" } : { state: "ready", preview: decodeTextPreview(bytes) }))
      .catch((): PreviewState => ({ state: "unavailable", reason: "failed" }))
      .then((next) => {
        if (!cancelled) {
          setPreviewState(next);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [attachmentId, readAttachment, attempt]);

  if (previewState.state === "unavailable") {
    return <AttachmentUnavailable reason={previewState.reason} onReload={() => setAttempt(attempt + 1)} className="attachment-text-preview" />;
  }
  if (previewState.state === "loading") {
    return <div className="attachment-text-preview hint" role="status">{translate("editor.pdfLoading")}</div>;
  }
  return (
    <div className="attachment-text-preview">
      <pre>{previewState.preview.text}</pre>
      {previewState.preview.truncated && <div className="hint" role="status">{translate("editor.textPreviewTruncated", { size: formatByteSize(MAX_TEXT_PREVIEW_BYTES) })}</div>}
    </div>
  );
}
