const PDFJS_VERSION = '4.10.38';
const PDFJS_BASE = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}`;

let pdfjsPromise = null;
let workerPromise = null;
let worker = null;
let progressListener = () => {};

async function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import(`${PDFJS_BASE}/pdf.min.mjs`).then((module) => {
      module.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}/pdf.worker.min.mjs`;
      return module;
    });
  }
  return pdfjsPromise;
}

async function loadOcrWorker() {
  if (worker) return worker;
  if (!workerPromise) {
    const tesseract = window.Tesseract;
    if (!tesseract) {
      throw new Error('Tesseract.js did not load. Check your internet connection and refresh the page.');
    }
    workerPromise = tesseract
      .createWorker('fra+eng', 1, {
        logger: (message) => {
          if (message?.status) {
            progressListener({
              phase: 'ocr',
              progress: Number(message.progress) || 0,
              message: message.status,
            });
          }
        },
      })
      .then((created) => {
        worker = created;
        return worker;
      })
      .catch((error) => {
        workerPromise = null;
        throw error;
      });
  }
  return workerPromise;
}

async function pdfToImages(file, onProgress) {
  const pdfjs = await loadPdfJs();
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
  const pageCount = Math.min(pdf.numPages, 3);
  const images = [];

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    onProgress?.({
      phase: 'rendering',
      progress: (pageNumber - 1) / pageCount,
      message: `Rendering PDF page ${pageNumber} of ${pageCount}`,
    });
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, viewport }).promise;
    images.push(canvas.toDataURL('image/png'));
    page.cleanup();
  }

  return { images, pageCount: pdf.numPages };
}

export async function recognizeDocument(file, { onProgress } = {}) {
  const notify = (payload) => {
    progressListener(payload);
    onProgress?.(payload);
  };

  notify({ phase: 'preparing', progress: 0, message: 'Preparing document' });

  let images = [];
  let pageCount = 1;
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    const rendered = await pdfToImages(file, notify);
    images = rendered.images;
    pageCount = rendered.pageCount;
  } else {
    images = [file];
  }

  notify({ phase: 'ocr', progress: 0, message: 'Loading OCR engine' });
  const ocrWorker = await loadOcrWorker();

  const texts = [];
  const confidences = [];
  for (let index = 0; index < images.length; index += 1) {
    notify({
      phase: 'ocr',
      progress: index / images.length,
      message: images.length > 1 ? `Reading page ${index + 1} of ${images.length}` : 'Reading document',
    });
    const result = await ocrWorker.recognize(images[index]);
    texts.push(result.data.text || '');
    confidences.push(Number(result.data.confidence) || 0);
  }

  const confidence = confidences.length
    ? confidences.reduce((sum, value) => sum + value, 0) / confidences.length
    : 0;

  notify({ phase: 'done', progress: 1, message: 'Text extracted' });

  return {
    text: texts.join('\n\n').trim(),
    confidence: Math.round(confidence * 10) / 10,
    pageCount,
  };
}

export async function disposeOcr() {
  if (worker) {
    const running = worker;
    worker = null;
    workerPromise = null;
    try {
      await running.terminate();
    } catch {
      // no-op
    }
  }
}

window.addEventListener('beforeunload', () => {
  disposeOcr();
});
