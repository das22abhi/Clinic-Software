export interface ExportColumn {
  key: string;
  label: string;
  type?: 'string' | 'number';
}

const RESTRICTED_PII_KEYS = new Set([
  'mobile',
  'patientMobile',
  'phone',
  'email',
  'address',
  'patientName',
  'fullName',
]);

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeXml(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Exports PII-minimized aggregate report rows to RFC-4180 CSV format.
 */
export function exportReportToCsv(
  reportTitle: string,
  columns: ExportColumn[],
  rows: Record<string, string | number>[],
): void {
  const safeColumns = columns.filter((col) => !RESTRICTED_PII_KEYS.has(col.key));
  const headerLine = safeColumns.map((col) => escapeCsvCell(col.label)).join(',');
  const dataLines = rows.map((row) =>
    safeColumns.map((col) => escapeCsvCell(row[col.key] ?? '')).join(','),
  );
  const csvContent = `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
  const slug = reportTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const stamp = new Date().toISOString().slice(0, 10);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `${slug}_${stamp}.csv`);
}

/**
 * Exports PII-minimized aggregate report rows to Excel-compatible SpreadsheetML (.xls).
 */
export function exportReportToExcel(
  reportTitle: string,
  columns: ExportColumn[],
  rows: Record<string, string | number>[],
): void {
  const safeColumns = columns.filter((col) => !RESTRICTED_PII_KEYS.has(col.key));
  const sheetName = reportTitle.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Report';

  const headerCells = safeColumns
    .map(
      (col) =>
        `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(col.label)}</Data></Cell>`,
    )
    .join('');

  const bodyRows = rows
    .map((row) => {
      const cells = safeColumns
        .map((col) => {
          const val = row[col.key] ?? '';
          const isNum = col.type === 'number' && typeof val === 'number' && Number.isFinite(val);
          return `<Cell><Data ss:Type="${isNum ? 'Number' : 'String'}">${escapeXml(val)}</Data></Cell>`;
        })
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Header">
   <Font ss:Bold="1" ss:Color="#0F172A"/>
   <Interior ss:Color="#F1F5F9" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="${escapeXml(sheetName)}">
  <Table>
   <Row>${headerCells}</Row>
   ${bodyRows}
  </Table>
 </Worksheet>
</Workbook>`;

  const slug = reportTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const stamp = new Date().toISOString().slice(0, 10);
  const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  triggerDownload(blob, `${slug}_${stamp}.xls`);
}
