import React, { useEffect, useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import {
  buildCode128SvgData,
  downloadSampleLabelPdf,
  generateQrDataUrl,
} from '../../lib/barcodeQr';
import type { LabSampleRecord } from '../../types/clinic';

interface SampleBarcodePreviewProps {
  sample: LabSampleRecord;
  compact?: boolean;
}

export function SampleBarcodePreview({ sample, compact = false }: SampleBarcodePreviewProps) {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [downloading, setDownloading] = useState(false);

  const code128 = useMemo(() => buildCode128SvgData(sample.barcodeValue), [sample.barcodeValue]);

  useEffect(() => {
    let cancelled = false;
    generateQrDataUrl(sample.qrPayload, compact ? 96 : 128)
      .then((url) => {
        if (!cancelled) setQrUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [sample.qrPayload, compact]);

  const handleDownloadLabel = async () => {
    setDownloading(true);
    try {
      await downloadSampleLabelPdf(sample);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className="bg-white border border-slate-200 rounded px-2.5 py-1.5 shrink-0">
          <svg
            viewBox={`0 0 ${code128.totalWidth} 36`}
            className={compact ? 'w-32 h-8' : 'w-44 h-10'}
            aria-label={`Barcode for ${sample.sampleCode}`}
          >
            {code128.bars.map((b, i) => (
              <rect key={i} x={b.x} y={2} width={b.w} height={32} fill="#0f172a" />
            ))}
          </svg>
          <div className="text-center font-mono text-[10px] font-semibold text-slate-800 tracking-wider mt-0.5">
            {sample.sampleCode}
          </div>
        </div>

        {qrUrl && (
          <img
            src={qrUrl}
            alt={`QR code for ${sample.sampleCode}`}
            className={`${compact ? 'w-12 h-12' : 'w-14 h-14'} rounded border border-slate-200 bg-white p-0.5 shrink-0`}
          />
        )}

        {!compact && (
          <div className="text-xs text-slate-600 min-w-0 space-y-0.5">
            <div className="font-medium text-slate-900 truncate">{sample.sampleType}</div>
            <div className="font-mono text-[11px] text-slate-500 truncate">
              {sample.orderNumber} · {sample.patientUhid}
            </div>
          </div>
        )}
      </div>

      <button
        type="button"
        disabled={downloading}
        onClick={() => void handleDownloadLabel()}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
      >
        <Printer className="w-3.5 h-3.5 text-teal-700" />
        {downloading ? 'Preparing...' : 'Print Label PDF'}
      </button>
    </div>
  );
}
