/**
 * tus 方式で Vimeo に動画を送る(ブラウザ専用)。
 * 送れた位置を Vimeo に確かめて、開き直したときや通信が切れたときも続きから送る。
 */

const CHUNK_BYTES = 16 * 1024 * 1024;

/** tus 方式で Vimeo に動画を送る。送れた位置を Vimeo に確かめて、続きから送る */
export async function tusUpload(file: Blob, uploadLink: string, onProgress: (ratio: number) => void): Promise<void> {
  const tusOffset = async (): Promise<number | null> => {
    const head = await fetch(uploadLink, { method: "HEAD", headers: { "Tus-Resumable": "1.0.0" } }).catch(() => null);
    const confirmed = head?.ok ? head.headers.get("Upload-Offset") : null;
    return confirmed ? Number(confirmed) : null;
  };
  // 開き直したときは、前回送れたところから
  let offset = (await tusOffset()) ?? 0;
  let failures = 0;
  onProgress(offset / file.size);
  while (offset < file.size) {
    const chunk = file.slice(offset, Math.min(offset + CHUNK_BYTES, file.size));
    try {
      const next = await new Promise<number>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("PATCH", uploadLink);
        xhr.setRequestHeader("Tus-Resumable", "1.0.0");
        xhr.setRequestHeader("Upload-Offset", String(offset));
        xhr.setRequestHeader("Content-Type", "application/offset+octet-stream");
        xhr.upload.onprogress = (e) => onProgress((offset + e.loaded) / file.size);
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            const header = xhr.getResponseHeader("Upload-Offset");
            resolve(header ? Number(header) : offset + chunk.size);
          } else {
            reject(new Error(`送信に失敗しました(${xhr.status})`));
          }
        };
        xhr.onerror = () => reject(new Error("通信が切れました"));
        xhr.send(chunk);
      });
      offset = next;
      failures = 0;
      onProgress(offset / file.size);
    } catch (e) {
      failures += 1;
      if (failures > 5) throw e;
      await new Promise((r) => setTimeout(r, 2000 * failures));
      const confirmed = await tusOffset();
      if (confirmed !== null) offset = confirmed;
    }
  }
}
