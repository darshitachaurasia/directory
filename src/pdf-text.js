import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { fileURLToPath } from 'node:url';

const standardFontDataUrl = fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url)).replaceAll('\\', '/');

export async function extractPdfText(bytes) {
  const task = getDocument({data: new Uint8Array(bytes), standardFontDataUrl, isEvalSupported: false, stopAtErrors: true});
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 20) throw new Error('Use a PDF with 20 pages or fewer.');
    let text = '';
    for (let index = 1; index <= pdf.numPages && text.length < 15000; index++) {
      const page = await pdf.getPage(index);
      const { items } = await page.getTextContent();
      text += items.map(item => item.str === undefined ? '' : item.str + (item.hasEOL ? '\n' : ' ')).join('') + '\n';
      page.cleanup();
    }
    return text.trim().slice(0, 15000);
  } catch (error) {
    if (error.message === 'Use a PDF with 20 pages or fewer.') throw error;
    throw new Error('Could not read this PDF. Use an unlocked PDF or paste the text into project notes.');
  } finally {
    await task.destroy();
  }
}

