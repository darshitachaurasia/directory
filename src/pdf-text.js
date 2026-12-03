import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Load the worker explicitly so serverless tracing includes it in the function.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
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
    if (error.name === 'PasswordException') throw new Error('This PDF requires a password. Upload an unlocked copy.');
    if (error.name === 'InvalidPDFException') throw new Error('The PDF appears damaged. Export a new PDF and try again.');
    console.error('PDF extraction failed', error.name);
    throw new Error('The PDF reader could not finish processing this file. Please try again.');
  } finally {
    await task.destroy();
  }
}

