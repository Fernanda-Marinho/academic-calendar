const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const { promisify } = require("util");

const execFileAsync = promisify(execFile);

async function hasNativeTesseract() {
  try {
    await execFileAsync("tesseract", ["--version"]);
    return true;
  } catch (_) {
    return false;
  }
}

async function renderPdfPages(pdfPath, outDir, dpi = 250) {
  const prefix = path.join(outDir, "page");
  await execFileAsync("pdftoppm", ["-png", "-r", String(dpi), pdfPath, prefix], {
    maxBuffer: 20 * 1024 * 1024,
  });
  const files = await fs.promises.readdir(outDir);
  return files
    .filter((name) => /^page-\d+\.png$/i.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((name) => path.join(outDir, name));
}

async function ocrImagesWithCli(imagePaths) {
  const pages = [];
  for (const imgPath of imagePaths) {
    const { stdout } = await execFileAsync(
      "tesseract",
      [imgPath, "stdout", "-l", "por", "--psm", "6"],
      { maxBuffer: 20 * 1024 * 1024 }
    );
    pages.push(stdout);
  }
  return pages.join("\n");
}

async function ocrImagesWithTesseractJs(imagePaths) {
  const { createWorker } = require("tesseract.js");
  const worker = await createWorker("por", 1, {
    cachePath: os.tmpdir(),
  });
  try {
    const pages = [];
    for (const imgPath of imagePaths) {
      const { data } = await worker.recognize(imgPath);
      pages.push(data.text || "");
    }
    return pages.join("\n");
  } finally {
    await worker.terminate();
  }
}

/**
 * Converts a scanned PDF buffer into text using pdftoppm + tesseract (CLI or tesseract.js).
 */
async function ocrPdfBuffer(buffer) {
  const tempDir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), "uefs-calendar-ocr-")
  );

  try {
    const pdfPath = path.join(tempDir, "input.pdf");
    await fs.promises.writeFile(pdfPath, buffer);

    const imagePaths = await renderPdfPages(pdfPath, tempDir);
    if (imagePaths.length === 0) {
      throw new Error("pdftoppm generated no page images");
    }

    if (await hasNativeTesseract()) {
      return await ocrImagesWithCli(imagePaths);
    }
    return await ocrImagesWithTesseractJs(imagePaths);
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true });
  }
}

module.exports = {
  ocrPdfBuffer,
};
