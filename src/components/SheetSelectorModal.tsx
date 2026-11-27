import React, { useState, useEffect, useRef } from 'react';
import Papa from 'papaparse';
import {
  X,
  FileSpreadsheet,
  Check,
  Layers,
  UploadCloud,
  AlertCircle,
  Plus,
  Trash2,
  Eye,
  AlertTriangle,
} from 'lucide-react';
import {
  PERSIAN_COLUMNS,
  formatPersianCount,
  formatPersianDate,
  formatPersianRial,
  normalizeJalaliDate,
  normalizeRawRow,
} from '../lib/financial-processing.ts';

export interface ExcelSheetInfo {
  id: string; // unique key: fileName + :: + sheetName
  fileName: string;
  sheetName: string;
  sourceLabel: string; // value stored in 'نام فایل' column
  rows: Record<string, unknown>[];
  validAmountCount: number;
  detectedColumns: string[];
  sampleDescriptions: string[];
}

interface SheetSelectorModalProps {
  isOpen: boolean;
  initialFiles?: File[];
  replaceExisting: boolean;
  onClose: () => void;
  onImportRows: (
    rows: Record<string, unknown>[],
    sourceLabel: string,
    replaceExisting: boolean
  ) => Promise<void>;
}

const HEADER_KEYWORDS = [
  'ردیف',
  'شماره ردیف',
  'تاریخ',
  'تاریخ تراکنش',
  'نوع تراکنش',
  'نوع سند',
  'نوع',
  'حساب/صندوق',
  'حساب / صندوق',
  'حساب بانکی',
  'حساب',
  'صندوق',
  'بانک',
  'دسته‌بندی',
  'دسته بندی',
  'شخص / محل',
  'شخص/محل',
  'نام شخص',
  'طرف حساب',
  'شرح',
  'شرح تراکنش',
  'عنوان',
  'مبلغ (ریال/تومان)',
  'مبلغ (ریال)',
  'مبلغ (تومان)',
  'مبلغ تراکنش',
  'مبلغ',
  'بدهکار',
  'بستانکار',
  'واریز',
  'برداشت',
  'توضیحات',
  'توضیح',
  'نام فایل',
  'روش پرداخت',
  'جزییات پرداخت',
  'زمان',
  'مانده',
  'date',
  'amount',
  'description',
  'type',
];

function cleanHeaderCell(val: unknown): string {
  return String(val ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Smartly extracts rows from a 2D matrix (from Excel or CSV), handling:
 * - Title/banner rows above the actual header row.
 * - Alternative Persian/English column names or debit/credit bank statement columns.
 * - Headerless files matching the standard 9-column order.
 */
function extractSmartMatrixRows(
  rawMatrix: unknown[][],
  sourceLabel: string
): {
  rows: Record<string, unknown>[];
  validAmountCount: number;
  detectedColumns: string[];
  sampleDescriptions: string[];
} {
  const nonEmptyMatrix = rawMatrix.filter(
    (row) =>
      Array.isArray(row) &&
      row.some((cell) => String(cell ?? '').trim() !== '')
  );

  if (nonEmptyMatrix.length === 0) {
    return {
      rows: [],
      validAmountCount: 0,
      detectedColumns: [],
      sampleDescriptions: [],
    };
  }

  let headerRowIdx = -1;
  let maxMatches = 0;

  for (let i = 0; i < Math.min(20, nonEmptyMatrix.length); i++) {
    const row = nonEmptyMatrix[i];
    if (!Array.isArray(row)) continue;

    let matches = 0;
    for (const cell of row) {
      const val = cleanHeaderCell(cell);
      if (!val) continue;
      const lowerVal = val.toLowerCase();
      if (
        HEADER_KEYWORDS.some(
          (kw) =>
            lowerVal === kw.toLowerCase() ||
            (val.length <= 24 && lowerVal.includes(kw.toLowerCase()))
        )
      ) {
        matches++;
      }
    }

    if (matches >= 2 && matches > maxMatches) {
      maxMatches = matches;
      headerRowIdx = i;
    }
  }

  let headers: string[] = [];
  let dataStartIdx = 0;
  let usePositionalFallback = false;

  if (headerRowIdx !== -1) {
    const rawHeaderRow = nonEmptyMatrix[headerRowIdx] as unknown[];
    headers = rawHeaderRow.map((cell, idx) => {
      const cleaned = cleanHeaderCell(cell);
      return cleaned || `ستون ${idx + 1}`;
    });
    dataStartIdx = headerRowIdx + 1;
  } else {
    const firstRow = nonEmptyMatrix[0] as unknown[];
    const firstCell = String(firstRow[0] ?? '').trim();
    const isFirstCellNumeric = /^[0-9۰-۹]+$/.test(firstCell);

    if (!isFirstCellNumeric && firstRow.length >= 2) {
      headers = firstRow.map((cell, idx) => {
        const cleaned = cleanHeaderCell(cell);
        return cleaned || `ستون ${idx + 1}`;
      });
      dataStartIdx = 1;
    } else {
      headers = [...PERSIAN_COLUMNS];
      dataStartIdx = 0;
      usePositionalFallback = true;
    }
  }

  const dataRows: Record<string, unknown>[] = [];
  let validAmountCount = 0;

  for (let i = dataStartIdx; i < nonEmptyMatrix.length; i++) {
    const row = nonEmptyMatrix[i] as unknown[];
    if (!Array.isArray(row)) continue;

    const obj: Record<string, unknown> = {};
    let hasMeaningfulValue = false;

    const colCount = Math.max(headers.length, row.length);

    for (let c = 0; c < colCount; c++) {
      const fallbackKey = usePositionalFallback
        ? PERSIAN_COLUMNS[c] || `col_${c + 1}`
        : `col_${c + 1}`;
      const key = headers[c] || fallbackKey;
      const rawCell = row[c];
      const val =
        rawCell instanceof Date ? normalizeJalaliDate(rawCell, '') : rawCell ?? '';

      if (String(val).trim() !== '') {
        hasMeaningfulValue = true;
      }

      // Preserve first non-empty duplicate header if any
      if (!(key in obj) || String(obj[key] ?? '').trim() === '') {
        obj[key] = val;
      }
    }

    if (hasMeaningfulValue) {
      if (!obj['نام فایل']) {
        obj['نام فایل'] = sourceLabel;
      }
      obj.__sourceFile = sourceLabel;
      const previewNorm = normalizeRawRow(obj, dataRows.length + 1, sourceLabel);
      if (previewNorm.amount !== 0) {
        validAmountCount++;
      }
      dataRows.push(obj);
    }
  }

  const sampleDescriptions = dataRows
    .slice(0, 3)
    .map((r, idx) => normalizeRawRow(r, idx + 1, sourceLabel).description)
    .filter(Boolean);

  return {
    rows: dataRows,
    validAmountCount,
    detectedColumns: headers.filter(Boolean),
    sampleDescriptions,
  };
}

/**
 * Smartly decodes CSV bytes supporting UTF-8 BOM, UTF-16LE/BE, and Windows-1256 (Persian/Arabic ANSI).
 */
async function decodeCsvTextSmart(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes);
  }

  const utf8Text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if (utf8Text.includes('\uFFFD')) {
    try {
      return new TextDecoder('windows-1256').decode(bytes);
    } catch {
      return utf8Text;
    }
  }
  return utf8Text;
}

async function parseSingleFileToSheets(file: File): Promise<ExcelSheetInfo[]> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  if (ext === 'json') {
    const text = await file.text();
    const json = JSON.parse(text);
    const rawRows: Record<string, unknown>[] = Array.isArray(json)
      ? json
      : Array.isArray(json.transactions)
      ? json.transactions
      : [];

    let validAmountCount = 0;
    const stampedRows: Record<string, unknown>[] = rawRows.map((r, idx) => {
      const origin = String(r['نام فایل'] || file.name);
      const rowObj = {
        ...r,
        'نام فایل': origin,
        __sourceFile: origin,
      };
      if (normalizeRawRow(rowObj, idx + 1, origin).amount !== 0) {
        validAmountCount++;
      }
      return rowObj;
    });

    return [
      {
        id: `${file.name}::JSON`,
        fileName: file.name,
        sheetName: 'داده‌های JSON',
        sourceLabel: file.name,
        rows: stampedRows,
        validAmountCount,
        detectedColumns:
          rawRows.length > 0 ? Object.keys(rawRows[0]) : [...PERSIAN_COLUMNS],
        sampleDescriptions: stampedRows
          .slice(0, 3)
          .map((r, i) => normalizeRawRow(r, i + 1, file.name).description)
          .filter(Boolean),
      },
    ];
  }

  if (ext === 'csv' || ext === 'txt') {
    const text = await decodeCsvTextSmart(file);
    const result = Papa.parse<unknown[]>(text, {
      header: false,
      skipEmptyLines: true,
    });
    const matrix = Array.isArray(result.data) ? result.data : [];
    const extracted = extractSmartMatrixRows(matrix, file.name);

    return [
      {
        id: `${file.name}::CSV`,
        fileName: file.name,
        sheetName: 'فایل CSV',
        sourceLabel: file.name,
        rows: extracted.rows,
        validAmountCount: extracted.validAmountCount,
        detectedColumns: extracted.detectedColumns,
        sampleDescriptions: extracted.sampleDescriptions,
      },
    ];
  }

  // Parse as Excel workbook (.xlsx, .xls, .xlsm, .xlsb, etc.) via dynamic import
  const XLSX = await import('xlsx');
  const buffer = await file.arrayBuffer();
  const data = new Uint8Array(buffer);
  const workbook = XLSX.read(data, {
    type: 'array',
    cellDates: true,
  });

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error(`هیچ شیتی در فایل اکسل «${file.name}» یافت نشد.`);
  }

  const hasMultipleSheets = workbook.SheetNames.length > 1;

  return workbook.SheetNames.map((sheetName) => {
    const ws = workbook.Sheets[sheetName];
    const sourceLabel = hasMultipleSheets
      ? `${file.name} (${sheetName})`
      : file.name;
    const sheetId = `${file.name}::${sheetName}`;

    if (!ws) {
      return {
        id: sheetId,
        fileName: file.name,
        sheetName,
        sourceLabel,
        rows: [],
        validAmountCount: 0,
        detectedColumns: [],
        sampleDescriptions: [],
      };
    }

    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      raw: false,
    });
    const extracted = extractSmartMatrixRows(matrix, sourceLabel);
    return {
      id: sheetId,
      fileName: file.name,
      sheetName,
      sourceLabel,
      rows: extracted.rows,
      validAmountCount: extracted.validAmountCount,
      detectedColumns: extracted.detectedColumns,
      sampleDescriptions: extracted.sampleDescriptions,
    };
  });
}

export const SheetSelectorModal: React.FC<SheetSelectorModalProps> = ({
  isOpen,
  initialFiles,
  replaceExisting,
  onClose,
  onImportRows,
}) => {
  const [sheets, setSheets] = useState<ExcelSheetInfo[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activePreviewId, setActivePreviewId] = useState<string>('');
  const [parsing, setParsing] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const processSelectedFiles = async (filesToProcess: File[], appendToList = false) => {
    if (!filesToProcess || filesToProcess.length === 0) return;
    setError(null);
    setParsing(true);

    try {
      const newlyExtracted: ExcelSheetInfo[] = [];
      const failedFiles: string[] = [];

      for (const file of filesToProcess) {
        try {
          const fileSheets = await parseSingleFileToSheets(file);
          newlyExtracted.push(...fileSheets);
        } catch (fileErr: any) {
          console.error(`Error parsing file ${file.name}:`, fileErr);
          failedFiles.push(`${file.name} (${fileErr?.message || 'فرمت نامعتبر'})`);
        }
      }

      if (newlyExtracted.length > 0) {
        setSheets((prev) => {
          const base = appendToList ? prev : [];
          const existingMap = new Map(base.map((item) => [item.id, item]));
          for (const item of newlyExtracted) {
            existingMap.set(item.id, item);
          }
          return Array.from(existingMap.values());
        });

        const nonEmptyNewIds = newlyExtracted
          .filter((s) => s.rows.length > 0)
          .map((s) => s.id);
        const idsToAutoSelect =
          nonEmptyNewIds.length > 0
            ? nonEmptyNewIds
            : newlyExtracted.map((s) => s.id);

        setSelectedIds((prev) => {
          const base = appendToList ? prev : [];
          return Array.from(new Set([...base, ...idsToAutoSelect]));
        });

        if (idsToAutoSelect[0]) {
          setActivePreviewId(idsToAutoSelect[0]);
        }
      }

      if (failedFiles.length > 0) {
        setError(
          `خطا در خواندن فایل‌های زیر: ${failedFiles.join(' ، ')}. لطفاً از سالم بودن فایل اکسل (XLSX / XLS) یا CSV اطمینان حاصل کنید.`
        );
      }
    } finally {
      setParsing(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setSubmitting(false);
    setIsDragging(false);
    if (initialFiles && initialFiles.length > 0) {
      processSelectedFiles(initialFiles, false);
    } else {
      setSheets([]);
      setSelectedIds([]);
      setActivePreviewId('');
      setError(null);
    }
  }, [isOpen, initialFiles]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) return null;

  const handleFileInputChange = (
    e: React.ChangeEvent<HTMLInputElement>,
    appendMode: boolean
  ) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (fileList.length > 0) {
      processSelectedFiles(fileList, appendMode);
    }
  };

  const handleDropFiles = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (parsing || submitting) return;
    const dropped = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
    if (dropped.length > 0) {
      processSelectedFiles(dropped, sheets.length > 0);
    }
  };

  const toggleSheetSelection = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
    setActivePreviewId(id);
  };

  const nonEmptySheetIds = sheets.filter((s) => s.rows.length > 0).map((s) => s.id);
  const allValidSelected =
    nonEmptySheetIds.length > 0 &&
    nonEmptySheetIds.every((id) => selectedIds.includes(id));

  const toggleSelectAllSheets = () => {
    if (allValidSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(
        nonEmptySheetIds.length > 0 ? nonEmptySheetIds : sheets.map((s) => s.id)
      );
    }
  };

  const removeFileFromQueue = (fileNameToRemove: string) => {
    const remaining = sheets.filter((s) => s.fileName !== fileNameToRemove);
    setSheets(remaining);
    const remainingIds = new Set(remaining.map((s) => s.id));
    setSelectedIds((prev) => prev.filter((id) => remainingIds.has(id)));
    if (remaining[0]) {
      setActivePreviewId(remaining[0].id);
    } else {
      setActivePreviewId('');
    }
  };

  const distinctFileNames = Array.from(new Set(sheets.map((s) => s.fileName)));

  const totalSelectedRows = sheets
    .filter((s) => selectedIds.includes(s.id))
    .reduce((acc, s) => acc + s.rows.length, 0);

  const previewSheetObj =
    sheets.find((s) => s.id === activePreviewId) ||
    sheets.find((s) => selectedIds.includes(s.id)) ||
    sheets[0];

  const handleConfirmImport = async () => {
    if (selectedIds.length === 0) {
      setError('لطفاً حداقل یک فایل یا شیت را برای درون‌ریزی انتخاب نمایید.');
      return;
    }

    const combinedRows: Record<string, unknown>[] = [];
    const selectedLabels: string[] = [];

    for (const s of sheets) {
      if (selectedIds.includes(s.id)) {
        for (const r of s.rows) {
          combinedRows.push(r);
        }
        selectedLabels.push(s.sourceLabel);
      }
    }

    if (combinedRows.length === 0) {
      setError(
        'موارد انتخاب‌شده فاقد هرگونه ردیف داده هستند. لطفاً فایل یا شیت دیگری را انتخاب کنید.'
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const label =
        selectedLabels.length <= 2
          ? selectedLabels.join(' ، ')
          : `${formatPersianCount(distinctFileNames.length)} فایل (${formatPersianCount(
              selectedLabels.length
            )} شیت)`;
      await onImportRows(combinedRows, label, replaceExisting);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'خطا در درون‌ریزی اطلاعات فایل‌های انتخابی.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={() => {
        if (!submitting) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4"
      dir="rtl"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(false);
        }}
        onDrop={handleDropFiles}
        className={`bg-white border rounded-t-2xl sm:rounded-2xl shadow-xl w-full max-w-5xl overflow-hidden flex flex-col max-h-[95dvh] sm:max-h-[92vh] transition-all ${
          isDragging ? 'border-teal-600 ring-4 ring-teal-500/20' : 'border-slate-200'
        }`}
      >
        {/* Hidden Multi-File Picker inside Modal */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".xlsx,.xls,.xlsm,.xlsb,.csv,.json,.txt"
          onChange={(e) => handleFileInputChange(e, sheets.length > 0)}
          className="hidden"
        />

        {/* Modal Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {replaceExisting
                  ? 'بازیابی اطلاعات از یک یا چند فایل'
                  : 'درون‌ریزی هوشمند فایل‌های اکسل و CSV'}
              </h2>
              <p className="hidden sm:block text-xs text-slate-500">
                انتخاب یا کشیدن و رها کردن هم‌زمان فایل‌های XLSX / XLS / CSV / JSON (با پشتیبانی خودکار از ستون‌های بدهکار/بستانکار و انکدینگ فارسی)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-2 sm:p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 rounded-lg transition-colors cursor-pointer shrink-0"
            aria-label="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 sm:space-y-5 flex-1">
          {error && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs leading-relaxed">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Step 1: Multi-File Selection Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="min-w-0 space-y-1">
              <div className="text-xs font-bold text-slate-700">
                ۱. فایل‌های انتخاب‌شده ({formatPersianCount(distinctFileNames.length)} فایل،{' '}
                {formatPersianCount(sheets.length)} شیت/برگه):
              </div>
              {distinctFileNames.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {distinctFileNames.map((fn) => (
                    <span
                      key={fn}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-xs font-semibold text-teal-800 max-w-full"
                    >
                      <span className="truncate max-w-[180px] sm:max-w-[200px]">{fn}</span>
                      <button
                        type="button"
                        onClick={() => removeFileFromQueue(fn)}
                        title="حذف این فایل از فهرست"
                        className="text-slate-400 hover:text-red-600 transition-colors cursor-pointer p-0.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-500">
                  می‌توانید یک یا چند فایل اکسل و CSV را انتخاب کنید یا در این پنجره رها نمایید.
                </div>
              )}
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 w-full sm:w-auto">
              {sheets.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSheets([]);
                    setSelectedIds([]);
                    setActivePreviewId('');
                    setError(null);
                  }}
                  disabled={parsing || submitting}
                  className="flex-1 sm:flex-initial min-h-[40px] sm:min-h-0 px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  پاک کردن لیست
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={parsing || submitting}
                className="flex-1 sm:flex-initial min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {sheets.length > 0 ? (
                  <>
                    <Plus className="w-4 h-4" />
                    <span>افزودن فایل‌های دیگر</span>
                  </>
                ) : (
                  <>
                    <UploadCloud className="w-4 h-4" />
                    <span>انتخاب فایل از سیستم</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Step 2: Sheet & File Selection */}
          {parsing ? (
            <div className="p-10 text-center space-y-3 border border-slate-200 rounded-xl">
              <div className="w-7 h-7 border-2 border-teal-700 border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-xs text-slate-600">
                در حال خواندن و استخراج اطلاعات فایل‌ها و شیت‌ها...
              </p>
            </div>
          ) : sheets.length > 0 ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-800">
                  ۲. فایل‌ها و شیت‌های مورد نظر برای درون‌ریزی را تیک بزنید:
                </label>

                {sheets.length > 1 && (
                  <button
                    type="button"
                    onClick={toggleSelectAllSheets}
                    className="text-xs font-semibold text-teal-700 hover:text-teal-800 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>
                      {allValidSelected
                        ? 'لغو انتخاب همه'
                        : `انتخاب همه (${formatPersianCount(sheets.length)} مورد)`}
                    </span>
                  </button>
                )}
              </div>

              {/* Interactive Sheet / File List Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-60 overflow-y-auto p-0.5">
                {sheets.map((sheet, idx) => {
                  const isSelected = selectedIds.includes(sheet.id);
                  const isPreviewActive = previewSheetObj?.id === sheet.id;
                  return (
                    <div
                      key={sheet.id}
                      onClick={() => toggleSheetSelection(sheet.id)}
                      className={`flex items-center justify-between gap-3 p-3 rounded-xl border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-teal-50/80 border-teal-600 shadow-2xs'
                          : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                      } ${isPreviewActive ? 'ring-2 ring-teal-500/40' : ''}`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            isSelected
                              ? 'bg-teal-700 border-teal-700 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5" />}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">
                            {formatPersianCount(idx + 1)}. {sheet.sourceLabel}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            شیت: {sheet.sheetName} | ستون‌های شناسایی‌شده:{' '}
                            {formatPersianCount(sheet.detectedColumns.length)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActivePreviewId(sheet.id);
                          }}
                          title="پیش‌نمایش این شیت بدون تغییر انتخاب"
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                            isPreviewActive
                              ? 'bg-teal-700 text-white'
                              : 'text-slate-400 hover:text-teal-700 hover:bg-teal-50'
                          }`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <span
                          className={`text-xs font-bold tabular-nums px-2 py-0.5 rounded ${
                            isSelected
                              ? 'bg-teal-700 text-white'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {formatPersianCount(sheet.rows.length)} ردیف
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Preview of the Active Selected Sheet using Exact Normalized Output */}
              {previewSheetObj && previewSheetObj.rows.length > 0 && (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="bg-slate-100 px-3.5 py-2 text-xs font-bold text-slate-700 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      پیش‌نمایش تطبیق‌شده «{previewSheetObj.sourceLabel}» (۳ ردیف اول از{' '}
                      {formatPersianCount(previewSheetObj.rows.length)} ردیف)
                    </span>
                    <div className="flex items-center gap-2 text-[11px] font-normal">
                      {previewSheetObj.validAmountCount === 0 ? (
                        <span className="inline-flex items-center gap-1 text-amber-800 bg-amber-100 px-2 py-0.5 rounded font-bold">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          هشدار: مبلغ غیرصفر در این شیت شناسایی نشد
                        </span>
                      ) : (
                        <span className="text-emerald-700 font-semibold tabular-nums">
                          {formatPersianCount(previewSheetObj.validAmountCount)} ردیف با مبلغ معتبر
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-[11px] border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          {PERSIAN_COLUMNS.map((col) => (
                            <th
                              key={col}
                              className="px-2.5 py-1.5 border-l border-slate-200 whitespace-nowrap"
                            >
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {previewSheetObj.rows.slice(0, 3).map((r, i) => {
                          const norm = normalizeRawRow(
                            r,
                            i + 1,
                            previewSheetObj.sourceLabel
                          );
                          const isWithdrawal = norm.amount < 0;
                          return (
                            <tr key={i} className="hover:bg-slate-50/60">
                              <td className="px-2.5 py-1.5 border-l border-slate-100 tabular-nums text-slate-600">
                                {formatPersianCount(norm.rowNumber)}
                              </td>
                              <td className="px-2.5 py-1.5 border-l border-slate-100 tabular-nums whitespace-nowrap">
                                {formatPersianDate(norm.date)}
                              </td>
                              <td
                                className={`px-2.5 py-1.5 border-l border-slate-100 font-bold whitespace-nowrap ${
                                  isWithdrawal ? 'text-red-700' : 'text-emerald-700'
                                }`}
                              >
                                {norm.type}
                              </td>
                              <td className="px-2.5 py-1.5 border-l border-slate-100 truncate max-w-[110px]">
                                {norm.account}
                              </td>
                              <td className="px-2.5 py-1.5 border-l border-slate-100 truncate max-w-[100px]">
                                {norm.category}
                              </td>
                              <td className="px-2.5 py-1.5 border-l border-slate-100 font-semibold truncate max-w-[140px]">
                                {norm.description}
                              </td>
                              <td
                                className={`px-2.5 py-1.5 border-l border-slate-100 font-bold tabular-nums whitespace-nowrap ${
                                  isWithdrawal ? 'text-red-700' : 'text-emerald-700'
                                }`}
                              >
                                {formatPersianRial(norm.amount, true)}
                              </td>
                              <td className="px-2.5 py-1.5 border-l border-slate-100 truncate max-w-[150px] text-slate-500">
                                {norm.note || '—'}
                              </td>
                              <td className="px-2.5 py-1.5 border-l border-slate-100 truncate max-w-[120px] text-teal-800">
                                {norm.sourceFile}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-6 sm:p-10 text-center cursor-pointer transition-colors space-y-2 ${
                isDragging
                  ? 'border-teal-600 bg-teal-50/70'
                  : 'border-slate-300 hover:border-teal-600 bg-slate-50/50'
              }`}
            >
              <UploadCloud className="w-9 h-9 sm:w-10 sm:h-10 text-teal-700 mx-auto" />
              <div className="text-xs sm:text-sm font-bold text-slate-800">
                فایل‌های اکسل (XLSX / XLS) یا CSV را اینجا رها کنید یا برای انتخاب لمس کنید
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500">
                می‌توانید چندین فایل را هم‌زمان انتخاب نمایید (با شناسایی خودکار سرستون‌ها، ستون بدهکار/بستانکار و انکدینگ فارسی CSV).
              </p>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-4 sm:px-6 py-3 sm:py-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <div className="text-xs text-slate-600 tabular-nums text-center sm:text-right">
            {sheets.length > 0 && (
              <>
                مجموع آماده درون‌ریزی:{' '}
                <span className="font-extrabold text-slate-900">
                  {formatPersianCount(totalSelectedRows)}
                </span>{' '}
                ردیف از{' '}
                <span className="font-bold text-teal-800">
                  {formatPersianCount(selectedIds.length)} شیت / فایل انتخابی
                </span>
              </>
            )}
          </div>

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="button"
              disabled={
                selectedIds.length === 0 ||
                totalSelectedRows === 0 ||
                submitting ||
                parsing
              }
              onClick={handleConfirmImport}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>
                {submitting
                  ? 'در حال درون‌ریزی...'
                  : `تایید و درون‌ریزی (${formatPersianCount(selectedIds.length)} مورد)`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
