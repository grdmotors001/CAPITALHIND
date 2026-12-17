// Combines all documents of a loan (images + PDF) into one PDF in the browser itself and downloads it.
// Documents never go to any server. pdf-lib is loaded on the first click
// (version fixed + integrity check, so a tampered file will not run at all).
const LIB_URL = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
const LIB_SRI = 'sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI';
const A4 = [595.28, 841.89];
const MARGIN = 24;

function loadPdfLib() {
  if (window.PDFLib) return Promise.resolve(window.PDFLib);
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = LIB_URL;
    el.integrity = LIB_SRI;
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(window.PDFLib);
    el.onerror = () => { el.remove(); reject(new Error('Could not load the PDF tool. Check your internet and try again.')); };
    document.head.appendChild(el);
  });
}

// Makes the photo upright (with camera rotation) and a smaller JPEG.
async function toJpeg(blob) {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * scale);
  cv.height = Math.round(bmp.height * scale);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
  const out = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.85));
  return out.arrayBuffer();
}

// The default PDF font can only write English characters.
const ascii = (s) => String(s || '').replace(/[^\x20-\x7E]/g, ' ').trim();

// docs: [{ url, title }]. Returns { added, failed: [title] }.
export async function downloadDocsAsPdf({ docs, fileName, onProgress }) {
  const { PDFDocument, StandardFonts } = await loadPdfLib();
  const out = await PDFDocument.create();
  const font = await out.embedFont(StandardFonts.HelveticaBold);
  const failed = [];
  let added = 0;

  for (let i = 0; i < docs.length; i += 1) {
    const { url, title } = docs[i];
    if (onProgress) onProgress(i + 1, docs.length);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const head = new TextDecoder().decode(await blob.slice(0, 5).arrayBuffer());
      if (head.startsWith('%PDF')) {
        const src = await PDFDocument.load(await blob.arrayBuffer()); // a password-protected PDF will fail here
        (await out.copyPages(src, src.getPageIndices())).forEach((p) => out.addPage(p));
      } else {
        const img = await out.embedJpg(await toJpeg(blob));
        const page = out.addPage(A4);
        page.drawText(ascii(title), { x: MARGIN, y: A4[1] - MARGIN - 12, size: 12, font });
        const maxW = A4[0] - MARGIN * 2;
        const maxH = A4[1] - MARGIN * 2 - 28;
        const s = Math.min(maxW / img.width, maxH / img.height);
        const w = img.width * s;
        const h = img.height * s;
        page.drawImage(img, { x: (A4[0] - w) / 2, y: MARGIN + (maxH - h) / 2, width: w, height: h });
      }
      added += 1;
    } catch (e) {
      console.warn('[docsPdf]', title, e.message || e);
      failed.push(title);
    }
  }

  if (!added) throw new Error('No document could be added to the PDF.');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([await out.save()], { type: 'application/pdf' }));
  link.download = `${String(fileName || 'documents').replace(/[\\/:*?"<>|]+/g, '-')}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  return { added, failed };
}
