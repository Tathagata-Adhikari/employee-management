import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { neutralizeCsvCell } from '../core/security.ts';

export interface ReportDataset {
  title: string;
  subtitle: string;
  generatedAt: string;
  columns: Array<{ key: string; label: string; width?: number }>;
  rows: Array<Record<string, string | number | null>>;
}

export function renderReportCsv(dataset: ReportDataset): Buffer {
  const header = dataset.columns.map((c) => neutralizeCsvCell(c.label)).join(',');
  const lines = dataset.rows.map((row) =>
    dataset.columns.map((c) => neutralizeCsvCell(row[c.key] ?? '')).join(',')
  );
  return Buffer.from([header, ...lines].join('\r\n'), 'utf8');
}

export async function renderReportXlsx(dataset: ReportDataset): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Meridian EMS';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(dataset.title.slice(0, 31));

  // Title banner
  sheet.addRow([dataset.title]);
  sheet.getRow(1).font = { bold: true, size: 14, color: { argb: 'FF0B0D12' } };
  sheet.addRow([`${dataset.subtitle} · Generated ${dataset.generatedAt}`]);
  sheet.getRow(2).font = { italic: true, size: 10, color: { argb: 'FF5A6270' } };
  sheet.addRow([]);

  // Headers
  const headerRow = sheet.addRow(dataset.columns.map((c) => c.label));
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF181C26' },
  };
  headerRow.alignment = { vertical: 'middle', horizontal: 'left' };

  dataset.columns.forEach((col, i) => {
    sheet.getColumn(i + 1).width = col.width || 18;
  });

  for (const row of dataset.rows) {
    sheet.addRow(dataset.columns.map((c) => row[c.key] ?? ''));
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function renderReportPdf(dataset: ReportDataset): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fillColor('#0B0D12').fontSize(18).text(dataset.title);
    doc.moveDown(0.2);
    doc.fillColor('#5A6270').fontSize(9).text(`${dataset.subtitle}  |  Generated: ${dataset.generatedAt}`);
    doc.moveDown(1);

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const colWidth = pageWidth / Math.max(1, dataset.columns.length);

    let y = doc.y;
    const drawHeader = () => {
      doc.rect(doc.page.margins.left, y, pageWidth, 22).fill('#181C26');
      doc.fillColor('#FFFFFF').fontSize(8);
      dataset.columns.forEach((col, i) => {
        doc.text(col.label, doc.page.margins.left + i * colWidth + 5, y + 7, {
          width: colWidth - 10,
          ellipsis: true,
          lineBreak: false,
        });
      });
      y += 22;
    };

    drawHeader();

    dataset.rows.forEach((row, idx) => {
      if (y > doc.page.height - 56) {
        doc.addPage();
        y = doc.page.margins.top;
        drawHeader();
      }
      if (idx % 2 === 1) {
        doc.rect(doc.page.margins.left, y, pageWidth, 18).fill('#F4F6FA');
      }
      doc.fillColor('#111318').fontSize(8);
      dataset.columns.forEach((col, i) => {
        doc.text(String(row[col.key] ?? ''), doc.page.margins.left + i * colWidth + 5, y + 5, {
          width: colWidth - 10,
          ellipsis: true,
          lineBreak: false,
        });
      });
      y += 18;
    });

    if (dataset.rows.length === 0) {
      doc.moveDown(1);
      doc.fillColor('#5A6270').fontSize(10).text('No matching records found for the selected filters.');
    }

    doc.end();
  });
}
