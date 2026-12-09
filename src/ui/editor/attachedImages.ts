// 本文に貼ってある写真を、上から順に並べる。写真を大きく出すダイアログで、前後の写真へ送るのに使う。

import type { Node as DocumentNode } from "@tiptap/pm/model";
import { ATTACHMENT_IMAGE_NODE } from "../../core/notes/bodyText";
import type { AttachmentToSave } from "./useAttachmentSave";

// position は、本文の中での写真のノードの位置。
export type AttachedImage = AttachmentToSave & { position: number };

export function attachedImagesIn(document: DocumentNode): AttachedImage[] {
  const images: AttachedImage[] = [];
  document.descendants((node, position) => {
    if (node.type.name === ATTACHMENT_IMAGE_NODE && typeof node.attrs.attachmentId === "string") {
      images.push({ position, attachmentId: node.attrs.attachmentId, fileName: String(node.attrs.fileName ?? ""), mimeType: String(node.attrs.mimeType) });
    }
  });
  return images;
}
