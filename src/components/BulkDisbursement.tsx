import React, { useState, useRef, useMemo, useEffect } from 'react';
import {
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Play,
  RotateCcw,
  Download,
  Search,
  ShieldCheck,
  Trash2,
  FileText,
  Sparkles,
  Users,
  Check,
  ChevronRight,
  Zap,
  ListPlus,
  Pencil,
  X,
  ClipboardPaste,
  QrCode,
  Layers,
  Plus,
} from 'lucide-react';
import {
  BulkDisbursementRow,
  BulkBatchStats,
  BatchExecutionProgress,
  parseBulkDisbursementCsv,
  revalidateBatchRows,
  generateSampleCsvContent,
  executeBulkDisbursementBatch,
  exportBatchAuditCsv,
  saveBulkPayrollDraft,
  loadBulkPayrollDraft,
  clearBulkPayrollDraft,
} from '../services/bulk/bulkDisbursement.service';
import { PaymentGateway, Transaction } from '../types';
import { TransactionQrModal } from './TransactionQrModal';

interface Props {
  onBatchCompleted?: () => void;
  onNavigateToLedger?: () => void;
  onOpenInvoice?: (tx: Transaction) => void;
  userEmail?: string;
  lang?: 'en' | 'bn';
  theme?: 'light' | 'dark';
}

type FilterView = 'ALL' | 'VALID' | 'ERRORS' | 'QUEUED' | 'COMPLETED' | 'FAILED';

export const BulkDisbursement: React.FC<Props> = ({
  onBatchCompleted,
  onNavigateToLedger,
  onOpenInvoice,
  userEmail,
  lang = 'en',
  theme = 'light',
}) => {
  const [initialRestored] = useState(() => loadBulkPayrollDraft());

  const [fileName, setFileName] = useState<string>(initialRestored?.draft.fileName ?? '');
  const [detectedColumns, setDetectedColumns] = useState<string[]>(
    initialRestored?.draft.detectedColumns ?? []
  );
  const [rows, setRows] = useState<BulkDisbursementRow[]>(initialRestored?.draft.rows ?? []);
  const [stats, setStats] = useState<BulkBatchStats | null>(initialRestored?.stats ?? null);
  const [filterView, setFilterView] = useState<FilterView>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Paste CSV modal/panel state
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');

  // Inline Edit state for fixing invalid payee rows quickly
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    recipientName: string;
    recipient: string;
    gateway: PaymentGateway;
    amount: string;
    note: string;
  } | null>(null);

  // Drag and drop state
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const appendFileInputRef = useRef<HTMLInputElement>(null);

  // Rapid Queueing & Execution state
  const [concurrency, setConcurrency] = useState<1 | 3 | 5>(
    initialRestored?.draft.concurrency ?? 3
  );
  const [showDispatchConfirm, setShowDispatchConfirm] = useState(false);
  const [pendingDispatchMode, setPendingDispatchMode] = useState<'SELECTED' | 'QUEUED'>('SELECTED');
  const [isExecuting, setIsExecuting] = useState(false);
  const [progress, setProgress] = useState<BatchExecutionProgress | null>(null);
  const [batchId, setBatchId] = useState<string>(initialRestored?.draft.batchId ?? '');
  const [isBatchFinished, setIsBatchFinished] = useState<boolean>(
    initialRestored?.draft.isBatchFinished ?? false
  );
  const [qrModalTx, setQrModalTx] = useState<Transaction | null>(null);

  // Auto-save CSV queue to localStorage whenever rows are added or modified
  const isFirstAutoSaveRenderRef = useRef(true);
  useEffect(() => {
    if (isFirstAutoSaveRenderRef.current) {
      isFirstAutoSaveRenderRef.current = false;
      return;
    }

    if (rows.length === 0) {
      clearBulkPayrollDraft();
      return;
    }

    saveBulkPayrollDraft({
      fileName,
      detectedColumns,
      rows,
      concurrency,
      batchId,
      isBatchFinished,
    });
  }, [rows, fileName, detectedColumns, concurrency, batchId, isBatchFinished]);

  // Process uploaded CSV string (replace or append)
  const handleProcessCsv = (content: string, name: string, append = false) => {
    setUploadError(null);
    const parsed = parseBulkDisbursementCsv(content);
    if (parsed.rows.length === 0) {
      setUploadError(
        lang === 'bn'
          ? 'ফাইলটিতে কোনো বৈধ পে-ই ডেটা পাওয়া যায়নি। সঠিক CSV কলাম ফরম্যাট পরীক্ষা করুন।'
          : 'No payee rows could be parsed from this file. Check that your CSV contains recipient and amount columns.'
      );
      return;
    }

    if (append && rows.length > 0) {
      const combined = revalidateBatchRows([...rows, ...parsed.rows]);
      setRows(combined.rows);
      setStats(combined.stats);
      setFileName((prev) => (prev ? `${prev} + ${name}` : name));
    } else {
      setRows(parsed.rows);
      setStats(parsed.stats);
      setFileName(name);
    }

    setDetectedColumns(parsed.detectedColumns);
    setIsBatchFinished(false);
    setProgress(null);
    setShowDispatchConfirm(false);
  };

  // Handle file drop
  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelected(e.dataTransfer.files[0], rows.length > 0);
    }
  };

  // Handle file input change
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>, append = false) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelected(e.target.files[0], append);
    }
    e.target.value = '';
  };

  const handleFileSelected = (file: File, append = false) => {
    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target?.result as string;
      if (text) {
        handleProcessCsv(text, file.name, append);
      }
    };
    reader.readAsText(file);
  };

  // Handle Paste CSV
  const handleParsePastedCsv = () => {
    if (!pasteText.trim()) return;
    handleProcessCsv(pasteText, `pasted_payroll_${new Date().toLocaleTimeString([], { hour12: false })}.csv`, rows.length > 0);
    setPasteText('');
    setShowPasteBox(false);
  };

  // Load sample payroll data
  const handleLoadSample = (withValidationDemo = false) => {
    const sample = generateSampleCsvContent(withValidationDemo);
    handleProcessCsv(
      sample,
      withValidationDemo ? 'payroll_validation_demo_2026.csv' : 'sample_company_payroll_2026.csv',
      false
    );
  };

  // Download sample CSV template file
  const handleDownloadTemplate = () => {
    const sample = generateSampleCsvContent(false);
    const blob = new Blob(['\uFEFF' + sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'PayHub_Payroll_Disbursement_Template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Clear current batch and remove saved localStorage draft
  const handleReset = () => {
    clearBulkPayrollDraft();
    setFileName('');
    setDetectedColumns([]);
    setRows([]);
    setStats(null);
    setProgress(null);
    setBatchId('');
    setIsBatchFinished(false);
    setShowDispatchConfirm(false);
    setUploadError(null);
    setEditingRowId(null);
    setEditDraft(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (appendFileInputRef.current) appendFileInputRef.current.value = '';
  };

  // Add a single payee row manually into the queue and open inline editor
  const handleAddManualRow = () => {
    const newId = `bulk_row_manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nextRowNumber = rows.length + 1;
    const newRow: BulkDisbursementRow = {
      id: newId,
      rowIndex: nextRowNumber,
      recipient: '',
      recipientName: `Payee #${nextRowNumber}`,
      amount: 0,
      currency: 'BDT',
      gateway: 'BKASH',
      note: 'Bulk Payroll Disbursement',
      reference: `PAY-${new Date().getFullYear()}-${String(nextRowNumber).padStart(4, '0')}`,
      selected: false,
      isValid: false,
      errors: ['Invalid bKash phone: must be 11 digits starting with 013-019', 'Amount must be greater than zero'],
      warnings: [],
      status: 'PENDING',
    };

    const revalidated = revalidateBatchRows([...rows, newRow]);
    setRows(revalidated.rows);
    setStats(revalidated.stats);
    if (!fileName) {
      setFileName('manual_payroll_queue.csv');
    }
    setIsBatchFinished(false);
    setFilterView('ALL');
    setEditingRowId(newId);
    setEditDraft({
      recipientName: newRow.recipientName,
      recipient: '',
      gateway: 'BKASH',
      amount: '',
      note: newRow.note,
    });
  };

  // Toggle selection for a valid row
  const toggleRowSelection = (rowId: string) => {
    setRows((prev) => {
      const next = prev.map((r) =>
        r.id === rowId && r.isValid && r.status !== 'COMPLETED'
          ? { ...r, selected: !r.selected }
          : r
      );
      setStats(revalidateBatchRows(next).stats);
      return next;
    });
  };

  const handleSelectAllValid = (selectAll: boolean) => {
    setRows((prev) => {
      const next = prev.map((r) =>
        r.isValid && r.status !== 'COMPLETED' ? { ...r, selected: selectAll } : r
      );
      setStats(revalidateBatchRows(next).stats);
      return next;
    });
  };

  // Stage selected valid rows into the Rapid Queue
  const handleStageSelectedInQueue = () => {
    setRows((prev) => {
      const next = prev.map((r) =>
        r.isValid && r.selected && r.status === 'PENDING'
          ? { ...r, status: 'QUEUED' as const }
          : r
      );
      setStats(revalidateBatchRows(next).stats);
      return next;
    });
  };

  // Remove invalid rows quickly
  const handleRemoveInvalidRows = () => {
    setRows((prev) => {
      const filtered = prev.filter((r) => r.isValid);
      const revalidated = revalidateBatchRows(filtered);
      setStats(revalidated.stats);
      return revalidated.rows;
    });
  };

  // Remove single row
  const handleDeleteRow = (rowId: string) => {
    setRows((prev) => {
      const filtered = prev.filter((r) => r.id !== rowId);
      const revalidated = revalidateBatchRows(filtered);
      setStats(revalidated.stats);
      return revalidated.rows;
    });
  };

  // Inline Edit Handlers
  const startEditRow = (row: BulkDisbursementRow) => {
    setEditingRowId(row.id);
    setEditDraft({
      recipientName: row.recipientName,
      recipient: row.recipient,
      gateway: row.gateway,
      amount: String(row.amount),
      note: row.note,
    });
  };

  const saveEditRow = (rowId: string) => {
    if (!editDraft) return;
    setRows((prev) => {
      const updated = prev.map((r) => {
        if (r.id !== rowId) return r;
        const parsedAmt = parseFloat(editDraft.amount) || 0;
        return {
          ...r,
          recipientName: editDraft.recipientName.trim() || r.recipientName,
          recipient: editDraft.recipient.trim(),
          gateway: editDraft.gateway,
          currency: (editDraft.gateway === 'STRIPE' ? 'USD' : 'BDT') as 'BDT' | 'USD',
          amount: parsedAmt,
          note: editDraft.note.trim() || r.note,
          selected: true,
          status: 'PENDING' as const,
        };
      });
      const revalidated = revalidateBatchRows(updated);
      setStats(revalidated.stats);
      return revalidated.rows;
    });
    setEditingRowId(null);
    setEditDraft(null);
  };

  // Compute targeted rows for dispatch
  const selectedPendingCount = useMemo(
    () => rows.filter((r) => r.isValid && r.selected && r.status !== 'COMPLETED').length,
    [rows]
  );

  const queuedRowsList = useMemo(
    () => rows.filter((r) => r.isValid && r.status === 'QUEUED'),
    [rows]
  );

  const selectedTotals = useMemo(() => {
    const target =
      pendingDispatchMode === 'QUEUED'
        ? queuedRowsList
        : rows.filter((r) => r.isValid && r.selected && r.status !== 'COMPLETED');
    let bdt = 0;
    let usd = 0;
    target.forEach((r) => {
      if (r.currency === 'BDT') bdt += r.amount;
      else usd += r.amount;
    });
    return { count: target.length, bdt, usd };
  }, [rows, queuedRowsList, pendingDispatchMode]);

  // Execute Batch Disbursement (no window.confirm - safe for iframes)
  const handleConfirmExecute = async () => {
    const targetList =
      pendingDispatchMode === 'QUEUED'
        ? queuedRowsList
        : rows.filter((r) => r.isValid && r.selected && r.status !== 'COMPLETED');

    if (targetList.length === 0) return;

    setShowDispatchConfirm(false);
    setIsExecuting(true);
    setIsBatchFinished(false);
    const currentBatchId = `BATCH-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    setBatchId(currentBatchId);

    const targetIds = new Set(targetList.map((r) => r.id));

    try {
      const result = await executeBulkDisbursementBatch(
        rows,
        currentBatchId,
        userEmail,
        (prog, updatedRow) => {
          setProgress(prog);
          setRows((prev) =>
            prev.map((r) => (r.id === updatedRow.id ? { ...updatedRow } : r))
          );
        },
        {
          concurrency,
          targetRowIds: targetIds,
        }
      );

      setRows(result.rows);
      setStats(revalidateBatchRows(result.rows).stats);
      setIsBatchFinished(true);
      if (onBatchCompleted) {
        onBatchCompleted();
      }
    } catch (err) {
      console.error('Batch execution error:', err);
    } finally {
      setIsExecuting(false);
    }
  };

  // Retry Failed Rows
  const handleRetryFailed = async () => {
    const failedRows = rows.filter((r) => r.status === 'FAILED');
    if (failedRows.length === 0) return;

    setIsExecuting(true);
    setIsBatchFinished(false);
    const targetIds = new Set(failedRows.map((r) => r.id));

    try {
      const retryBatchId = `${batchId || 'BATCH'}-RETRY`;
      const preparedRows = rows.map((r) =>
        targetIds.has(r.id) ? { ...r, isValid: true, status: 'QUEUED' as const } : r
      );

      const result = await executeBulkDisbursementBatch(
        preparedRows,
        retryBatchId,
        userEmail,
        (prog, updatedRow) => {
          setProgress(prog);
          setRows((prev) =>
            prev.map((r) => (r.id === updatedRow.id ? { ...updatedRow } : r))
          );
        },
        { concurrency, targetRowIds: targetIds }
      );

      setRows(result.rows);
      setStats(revalidateBatchRows(result.rows).stats);
      setIsBatchFinished(true);
      if (onBatchCompleted) {
        onBatchCompleted();
      }
    } catch (err) {
      console.error('Retry execution error:', err);
    } finally {
      setIsExecuting(false);
    }
  };

  // Export Batch Audit CSV
  const handleExportAudit = () => {
    if (rows.length === 0) return;
    const { filename, blobUrl } = exportBatchAuditCsv(batchId || 'DRAFT', rows);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(blobUrl);
  };

  // Filter rows based on search and active tab
  const filteredRows = rows.filter((r) => {
    if (filterView === 'VALID' && !r.isValid) return false;
    if (filterView === 'ERRORS' && r.isValid) return false;
    if (filterView === 'QUEUED' && r.status !== 'QUEUED') return false;
    if (filterView === 'COMPLETED' && r.status !== 'COMPLETED') return false;
    if (filterView === 'FAILED' && r.status !== 'FAILED') return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = r.recipientName.toLowerCase().includes(q);
      const matchRec = r.recipient.toLowerCase().includes(q);
      const matchRef = r.reference.toLowerCase().includes(q);
      const matchTrx = (r.trxId || '').toLowerCase().includes(q);
      if (!matchName && !matchRec && !matchRef && !matchTrx) return false;
    }
    return true;
  });

  const isLight = theme === 'light';

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="p-6 rounded-2xl brand-card-hub border border-slate-200 dark:border-slate-800 shadow-xl flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="p-2 rounded-xl bg-indigo-600 text-white shadow-md">
              <Users className="w-5 h-5" />
            </span>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white">
              {lang === 'bn' ? 'বাল্ক সিএসভি ডিসবার্সমেন্ট ও র‍্যাপিড কিউ' : 'Bulk CSV Disbursement & Rapid Queue'}
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
              Parallel Queue Engine
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {lang === 'bn'
              ? 'সিএসভি ফাইল আপলোড বা পেস্ট করুন, প্রাপকের তথ্য যাচাই ও সংশোধন করুন এবং একসাথে একাধিক ডিসবার্সমেন্ট কিউ করে দ্রুত পাঠান'
              : 'Upload or paste CSV payroll spreadsheets, validate & inline-fix payee details, and rapidly queue concurrent bKash, Nagad & Stripe disbursements'}
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPasteBox((v) => !v)}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold shadow-sm transition cursor-pointer ${
              showPasteBox
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'CSV পেস্ট করুন' : 'Paste CSV'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold shadow-sm transition cursor-pointer"
            title="Download CSV template"
          >
            <Download className="w-3.5 h-3.5 text-indigo-500" />
            <span>{lang === 'bn' ? 'টেমপ্লেট' : 'Template'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleLoadSample(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-300 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-xs font-bold shadow-sm transition cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>{lang === 'bn' ? 'স্যাম্পল পেরোল লোড' : 'Load Sample Payroll'}</span>
          </button>
        </div>
      </div>

      {/* Paste CSV / Spreadsheet Drawer */}
      {showPasteBox && (
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-800 shadow-lg space-y-3 animate-in fade-in">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ClipboardPaste className="w-4 h-4 text-indigo-500" />
              <span>
                {lang === 'bn'
                  ? 'এক্সেল বা গুগল শিট থেকে কপি করা CSV/TSV ডেটা পেস্ট করুন'
                  : 'Paste CSV or Excel/Sheets Tab-Separated Payee Data'}
              </span>
            </h3>
            <button
              type="button"
              onClick={() => setShowPasteBox(false)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <textarea
            rows={4}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={`Phone_or_Email,Name,Amount,Gateway,Memo,Reference_ID\n01712345678,Rahim Uddin,15000,BKASH,May Salary,SAL-101`}
            className="w-full rounded-xl p-3 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleParsePastedCsv}
              disabled={!pasteText.trim()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition shadow cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {rows.length > 0
                  ? lang === 'bn'
                    ? 'ব্যাচে যুক্ত করুন'
                    : 'Append to Queue'
                  : lang === 'bn'
                  ? 'পার্স ও ভ্যালিডেট করুন'
                  : 'Parse & Validate'}
              </span>
            </button>
          </div>
        </div>
      )}

      {uploadError && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{uploadError}</span>
        </div>
      )}

      {/* Upload Dropzone (When no file loaded) */}
      {rows.length === 0 && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`p-10 rounded-2xl border-2 border-dashed transition-all cursor-pointer text-center flex flex-col items-center justify-center gap-3 ${
            isDragging
              ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30 scale-[1.01]'
              : 'border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-slate-900/60 hover:border-indigo-400 hover:bg-indigo-50/20 shadow-md'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/plain"
            onChange={(e) => handleFileChange(e, false)}
            className="hidden"
          />
          <div className="w-16 h-16 rounded-2xl bg-indigo-100 dark:bg-indigo-950/70 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shadow-md">
            <Upload className="w-8 h-8" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {lang === 'bn' ? 'সিএসভি ফাইল ড্র্যাগ ও ড্রপ করুন অথবা ব্রাউজ করুন' : 'Drag & Drop CSV File or Browse'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
              {lang === 'bn'
                ? 'কলামসমূহ: Phone_or_Email, Name, Amount, Gateway (BKASH / NAGAD / STRIPE), Memo, Reference_ID'
                : 'Auto-maps Phone/Email, Payee Name, Amount, Gateway (BKASH / NAGAD / STRIPE), Memo, and Reference columns'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            <span className="text-xs px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
              Comma / Semicolon / Tab Delimited
            </span>
            <span className="text-xs px-3 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-medium">
              Auto Phone &amp; Email Validation
            </span>
          </div>
        </div>
      )}

      {/* Loaded Batch Summary, Queue Controls & Table */}
      {stats && rows.length > 0 && (
        <div className="space-y-6">
          {/* Top File Meta, Append CSV & Reset Bar */}
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <FileSpreadsheet className="w-5 h-5 text-emerald-500 shrink-0" />
              <div>
                <span className="font-bold text-slate-900 dark:text-white text-sm">
                  {fileName}
                </span>
                <span className="text-slate-500 ml-2 font-mono">
                  ({stats.totalRows} {lang === 'bn' ? 'টি পে-ই' : 'payees parsed'})
                </span>
              </div>
              {detectedColumns.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 ml-1">
                  {detectedColumns.slice(0, 6).map((col, idx) => (
                    <span
                      key={idx}
                      className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono text-[10px]"
                    >
                      {col}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-end">
              <input
                ref={appendFileInputRef}
                type="file"
                accept=".csv,.tsv,.txt,text/csv,text/plain"
                onChange={(e) => handleFileChange(e, true)}
                className="hidden"
              />
              <button
                type="button"
                onClick={handleAddManualRow}
                disabled={isExecuting}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 font-semibold transition cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'পে-ই যোগ করুন' : 'Add Payee'}</span>
              </button>

              <button
                type="button"
                onClick={() => appendFileInputRef.current?.click()}
                disabled={isExecuting}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-semibold transition cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'আরও CSV যোগ করুন' : 'Append CSV'}</span>
              </button>

              {stats.invalidRows > 0 && (
                <button
                  type="button"
                  onClick={handleRemoveInvalidRows}
                  disabled={isExecuting}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-semibold transition cursor-pointer disabled:opacity-50"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? `ত্রুটিপূর্ণ মুছুন (${stats.invalidRows})` : `Prune Invalid (${stats.invalidRows})`}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleExportAudit}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold shadow-sm transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-emerald-500" />
                <span>{lang === 'bn' ? 'অডিট CSV' : 'Export Audit CSV'}</span>
              </button>

              <button
                type="button"
                onClick={handleReset}
                disabled={isExecuting}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                <span>{lang === 'bn' ? 'মুছুন' : 'Clear'}</span>
              </button>
            </div>
          </div>

          {/* KPI Statistics Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                {lang === 'bn' ? 'মোট প্রাপক' : 'Total Payees'}
              </span>
              <div className="text-2xl font-black text-slate-900 dark:text-white font-mono mt-1">
                {stats.totalRows}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                {stats.bkashCount} bK &bull; {stats.nagadCount} NG &bull; {stats.stripeCount} St
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900/90 border border-emerald-200 dark:border-emerald-900/50 shadow-sm">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 block">
                {lang === 'bn' ? 'সঠিক ও প্রস্তুত' : 'Valid & Ready'}
              </span>
              <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 font-mono mt-1">
                {stats.validRows}
              </div>
              <div className="text-[10px] text-emerald-500 mt-0.5">
                {stats.selectedRows} selected for queue
              </div>
            </div>

            <div
              className={`p-4 rounded-xl bg-white dark:bg-slate-900/90 border shadow-sm ${
                stats.invalidRows > 0
                  ? 'border-rose-300 dark:border-rose-900/60 ring-1 ring-rose-500/20'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <span
                className={`text-[11px] font-bold uppercase tracking-wider block ${
                  stats.invalidRows > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'
                }`}
              >
                {lang === 'bn' ? 'ত্রুটিযুক্ত' : 'Validation Errors'}
              </span>
              <div
                className={`text-2xl font-black font-mono mt-1 ${
                  stats.invalidRows > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'
                }`}
              >
                {stats.invalidRows}
              </div>
              <div className="text-[10px] text-rose-500 mt-0.5">
                {stats.invalidRows > 0 ? 'Edit inline or prune' : 'Zero validation errors'}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900/90 border border-cyan-200 dark:border-cyan-900/50 shadow-sm">
              <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400 block">
                {lang === 'bn' ? 'কিউতে থাকা অনুরোধ' : 'Queued Requests'}
              </span>
              <div className="text-2xl font-black text-cyan-600 dark:text-cyan-400 font-mono mt-1">
                {stats.queuedRows}
              </div>
              <div className="text-[10px] text-cyan-500 mt-0.5">
                Staged for rapid dispatch
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                {lang === 'bn' ? 'মোট টাকা (BDT)' : 'Total BDT'}
              </span>
              <div className="text-xl font-black text-slate-900 dark:text-white font-mono mt-1">
                ৳{stats.totalGrossBdt.toLocaleString('en-US', { minimumFractionDigits: 0 })}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Est. fee ৳{stats.estimatedFeesBdt.toLocaleString()}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                {lang === 'bn' ? 'মোট ডলার (USD)' : 'Total USD'}
              </span>
              <div className="text-xl font-black text-indigo-600 dark:text-indigo-400 font-mono mt-1">
                ${stats.totalGrossUsd.toLocaleString('en-US', { minimumFractionDigits: 0 })}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Stripe Global payouts
              </div>
            </div>
          </div>

          {/* Rapid Disbursement Queue Toolbar */}
          <div className="p-4 rounded-2xl bg-indigo-50/80 dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/60 shadow-md flex flex-col xl:flex-row items-start xl:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center gap-2 font-bold text-indigo-900 dark:text-indigo-200">
                <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>{lang === 'bn' ? 'র‍্যাপিড কিউ কন্ট্রোল' : 'Rapid Queue Controls'}</span>
              </div>

              {/* Speed / Concurrency Selector */}
              <div className="flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <span className="text-[10px] font-bold uppercase text-slate-400 px-2 flex items-center gap-1">
                  <Zap className="w-3 h-3 text-amber-500" />
                  Speed:
                </span>
                {([1, 3, 5] as const).map((speed) => (
                  <button
                    key={speed}
                    type="button"
                    disabled={isExecuting}
                    onClick={() => setConcurrency(speed)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                      concurrency === speed
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {speed === 1 ? '1x Safe' : speed === 3 ? '3x Rapid' : '5x Turbo'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto justify-end">
              <button
                type="button"
                onClick={handleStageSelectedInQueue}
                disabled={isExecuting || selectedPendingCount === 0}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-cyan-500/50 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold shadow-sm transition cursor-pointer disabled:opacity-50"
              >
                <ListPlus className="w-3.5 h-3.5" />
                <span>
                  {lang === 'bn'
                    ? `কিউতে যুক্ত করুন (${selectedPendingCount})`
                    : `Stage in Queue (${selectedPendingCount})`}
                </span>
              </button>

              {queuedRowsList.length > 0 && (
                <button
                  type="button"
                  disabled={isExecuting}
                  onClick={() => {
                    setPendingDispatchMode('QUEUED');
                    setShowDispatchConfirm(true);
                  }}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-emerald-600 hover:brightness-110 text-white text-xs font-bold shadow-md transition cursor-pointer disabled:opacity-50"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'bn'
                      ? `কিউ ডিসপ্যাচ করুন (${queuedRowsList.length})`
                      : `Dispatch Queued (${queuedRowsList.length})`}
                  </span>
                </button>
              )}

              <button
                type="button"
                disabled={isExecuting || selectedPendingCount === 0}
                onClick={() => {
                  setPendingDispatchMode('SELECTED');
                  setShowDispatchConfirm(true);
                }}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-emerald-600 hover:brightness-110 text-white font-bold text-xs shadow-lg transition cursor-pointer active:scale-95 disabled:opacity-50"
              >
                <Play className={`w-3.5 h-3.5 ${isExecuting ? 'animate-spin' : ''}`} />
                <span>
                  {isExecuting
                    ? lang === 'bn'
                      ? 'প্রসেসিং হচ্ছে...'
                      : 'Dispatching...'
                    : lang === 'bn'
                    ? `এখনই কিউ ও ডিসবার্স (${selectedPendingCount})`
                    : `Queue & Execute (${selectedPendingCount})`}
                </span>
              </button>
            </div>
          </div>

          {/* Inline Safe Confirmation Banner (replaces window.confirm for iframe compatibility) */}
          {showDispatchConfirm && selectedTotals.count > 0 && (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border-2 border-amber-400 dark:border-amber-700 shadow-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-in fade-in">
              <div className="space-y-0.5 text-xs">
                <div className="font-extrabold text-amber-900 dark:text-amber-200 flex items-center gap-2 text-sm">
                  <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span>
                    {lang === 'bn'
                      ? `${selectedTotals.count}টি ডিসবার্সমেন্ট অনুরোধ প্রসেস নিশ্চিত করুন`
                      : `Confirm Rapid Dispatch of ${selectedTotals.count} Disbursement Requests`}
                  </span>
                </div>
                <p className="text-amber-800 dark:text-amber-300 font-mono">
                  Total Volume:{' '}
                  {selectedTotals.bdt > 0 && <strong>৳{selectedTotals.bdt.toLocaleString()} BDT</strong>}
                  {selectedTotals.bdt > 0 && selectedTotals.usd > 0 && ' + '}
                  {selectedTotals.usd > 0 && <strong>${selectedTotals.usd.toLocaleString()} USD</strong>}
                  {' '} &bull; Concurrency: <strong>{concurrency}x</strong>
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowDispatchConfirm(false)}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmExecute}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'নিশ্চিত ও পাঠান' : 'Confirm & Execute'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Active Live Progress Bar (During execution or upon finish) */}
          {(isExecuting || isBatchFinished) && progress && (
            <div className="p-5 rounded-2xl bg-slate-900 text-white border-2 border-indigo-500/50 shadow-2xl space-y-3 animate-in fade-in">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className={`w-3 h-3 rounded-full ${isBatchFinished ? 'bg-emerald-400' : 'bg-indigo-400 animate-ping'}`} />
                  <span className="font-bold text-sm">
                    {isBatchFinished
                      ? lang === 'bn'
                        ? 'ব্যাচ প্রসেসিং সম্পন্ন হয়েছে!'
                        : 'Batch Disbursement Completed!'
                      : lang === 'bn'
                      ? 'লাইভ ব্যাচ প্রসেসিং চলছে...'
                      : `Rapid Queue Processing (${concurrency}x Concurrency)...`}
                  </span>
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-800 text-indigo-300 border border-slate-700">
                    {batchId}
                  </span>
                </div>

                <div className="flex items-center gap-3 text-xs font-mono">
                  <span className="text-emerald-400">
                    ✓ {progress.completed} {lang === 'bn' ? 'সফল' : 'success'}
                  </span>
                  {progress.failed > 0 && (
                    <span className="text-rose-400">
                      ✗ {progress.failed} {lang === 'bn' ? 'ব্যর্থ' : 'failed'}
                    </span>
                  )}
                  <span className="text-slate-300 font-bold text-sm">
                    {progress.percent}%
                  </span>
                </div>
              </div>

              <div className="w-full h-3 rounded-full bg-slate-800 overflow-hidden border border-slate-700">
                <div
                  className="h-full bg-gradient-to-r from-indigo-500 via-teal-400 to-emerald-400 transition-all duration-300"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>

              {progress.currentRow && !isBatchFinished && (
                <div className="text-[11px] text-slate-400 flex items-center justify-between pt-1">
                  <span>
                    Dispatching row #{progress.currentRow.rowIndex}:{' '}
                    <strong className="text-white font-mono">
                      {progress.currentRow.recipientName} ({progress.currentRow.recipient})
                    </strong>
                  </span>
                  <span className="font-mono text-indigo-400">
                    {progress.currentRow.currency} {progress.currentRow.amount} via {progress.currentRow.gateway}
                  </span>
                </div>
              )}

              {isBatchFinished && (
                <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 text-xs">
                  <span className="text-emerald-400 flex items-center gap-1.5 font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {lang === 'bn'
                        ? `${progress.completed}টি সফল ডিসবার্সমেন্ট লেজারে সেভ হয়েছে`
                        : `${progress.completed} successful disbursements committed to ledger`}
                    </span>
                  </span>

                  <div className="flex items-center gap-2">
                    {progress.failed > 0 && (
                      <button
                        type="button"
                        onClick={handleRetryFailed}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold transition shadow cursor-pointer text-xs"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'ব্যর্থগুলো পুনরায় চেষ্টা করুন' : 'Retry Failed Rows'}</span>
                      </button>
                    )}

                    {onNavigateToLedger && (
                      <button
                        type="button"
                        onClick={onNavigateToLedger}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold transition shadow cursor-pointer text-xs"
                      >
                        <span>{lang === 'bn' ? 'লেজারে ট্রানজ্যাকশন দেখুন' : 'View in Ledger'}</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Main Table Controls & Filters */}
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setFilterView('ALL')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                  filterView === 'ALL'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {lang === 'bn' ? 'সবগুলো' : 'All'} ({rows.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterView('VALID')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                  filterView === 'VALID'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {lang === 'bn' ? 'সঠিক' : 'Valid'} ({stats.validRows})
              </button>
              <button
                type="button"
                onClick={() => setFilterView('QUEUED')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                  filterView === 'QUEUED'
                    ? 'bg-cyan-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {lang === 'bn' ? 'কিউড' : 'Queued'} ({stats.queuedRows})
              </button>
              <button
                type="button"
                onClick={() => setFilterView('ERRORS')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                  filterView === 'ERRORS'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {lang === 'bn' ? 'ত্রুটি' : 'Errors'} ({stats.invalidRows})
              </button>
              {rows.some((r) => r.status === 'COMPLETED' || r.status === 'FAILED') && (
                <>
                  <button
                    type="button"
                    onClick={() => setFilterView('COMPLETED')}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                      filterView === 'COMPLETED'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    ✓ {lang === 'bn' ? 'সফল' : 'Success'} ({rows.filter((r) => r.status === 'COMPLETED').length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterView('FAILED')}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                      filterView === 'FAILED'
                        ? 'bg-rose-600 text-white shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    ✗ {lang === 'bn' ? 'ব্যর্থ' : 'Failed'} ({rows.filter((r) => r.status === 'FAILED').length})
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleSelectAllValid(selectedPendingCount < stats.validRows)}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                  isLight
                    ? 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                    : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                {selectedPendingCount < stats.validRows ? 'Select All Valid' : 'Deselect All'}
              </button>

              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={lang === 'bn' ? 'নাম বা একাউন্ট খুঁজুন...' : 'Search payee or ref...'}
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          </div>

          {/* Table Container */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-md overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-400 uppercase tracking-wider text-[11px] border-b border-slate-200 dark:border-slate-800 font-bold">
                  <tr>
                    <th className="py-3 px-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={stats.validRows > 0 && selectedPendingCount === stats.validRows}
                        onChange={(e) => handleSelectAllValid(e.target.checked)}
                        className="rounded border-slate-300 text-indigo-600 cursor-pointer"
                        aria-label="Select all valid payees"
                      />
                    </th>
                    <th className="py-3 px-3">#</th>
                    <th className="py-3 px-4">{lang === 'bn' ? 'প্রাপকের নাম' : 'Payee Name'}</th>
                    <th className="py-3 px-4">{lang === 'bn' ? 'অ্যাকাউন্ট / ফোন' : 'Account / Phone'}</th>
                    <th className="py-3 px-4">{lang === 'bn' ? 'গেটওয়ে' : 'Gateway'}</th>
                    <th className="py-3 px-4 text-right">{lang === 'bn' ? 'অ্যামাউন্ট' : 'Amount'}</th>
                    <th className="py-3 px-4">{lang === 'bn' ? 'স্ট্যাটাস / ভ্যালিডেশন' : 'Validation / Queue Status'}</th>
                    <th className="py-3 px-4">{lang === 'bn' ? 'রেফারেন্স / নোট' : 'Ref & Memo'}</th>
                    <th className="py-3 px-4 text-right">{lang === 'bn' ? 'অ্যাকশন' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-slate-400">
                        {lang === 'bn' ? 'কোনো রেকর্ড পাওয়া যায়নি।' : 'No records match the current filter.'}
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((row) => {
                      const isEditing = editingRowId === row.id && editDraft;
                      return (
                        <tr
                          key={row.id}
                          className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 transition ${
                            !row.isValid
                              ? 'bg-rose-50/40 dark:bg-rose-950/20'
                              : row.status === 'COMPLETED'
                              ? 'bg-emerald-50/30 dark:bg-emerald-950/20'
                              : row.status === 'QUEUED'
                              ? 'bg-cyan-50/30 dark:bg-cyan-950/20'
                              : ''
                          }`}
                        >
                          <td className="py-3 px-3 text-center">
                            <input
                              type="checkbox"
                              disabled={!row.isValid || row.status === 'COMPLETED' || isExecuting}
                              checked={row.selected && row.isValid}
                              onChange={() => toggleRowSelection(row.id)}
                              className="rounded border-slate-300 text-indigo-600 cursor-pointer disabled:opacity-40"
                            />
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-400">
                            {row.rowIndex}
                          </td>
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                            {isEditing ? (
                              <input
                                type="text"
                                value={editDraft.recipientName}
                                onChange={(e) => setEditDraft({ ...editDraft, recipientName: e.target.value })}
                                className="w-full rounded px-2 py-1 border border-indigo-400 bg-white dark:bg-slate-950 text-xs"
                              />
                            ) : (
                              row.recipientName
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">
                            {isEditing ? (
                              <input
                                type="text"
                                value={editDraft.recipient}
                                onChange={(e) => setEditDraft({ ...editDraft, recipient: e.target.value })}
                                className="w-full rounded px-2 py-1 border border-indigo-400 bg-white dark:bg-slate-950 text-xs font-mono"
                              />
                            ) : (
                              <>
                                {row.recipient}
                                {row.warnings.length > 0 && (
                                  <span
                                    className="ml-1.5 inline-block text-[10px] text-amber-600 dark:text-amber-400"
                                    title={row.warnings.join('; ')}
                                  >
                                    ⚠️
                                  </span>
                                )}
                              </>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            {isEditing ? (
                              <select
                                value={editDraft.gateway}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, gateway: e.target.value as PaymentGateway })
                                }
                                className="rounded px-2 py-1 border border-indigo-400 bg-white dark:bg-slate-950 text-xs font-bold"
                              >
                                <option value="BKASH">BKASH</option>
                                <option value="NAGAD">NAGAD</option>
                                <option value="STRIPE">STRIPE</option>
                              </select>
                            ) : (
                              <span
                                className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold font-mono uppercase ${
                                  row.gateway === 'BKASH'
                                    ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800'
                                    : row.gateway === 'NAGAD'
                                    ? 'bg-orange-100 dark:bg-orange-950 text-orange-700 dark:text-orange-300 border border-orange-300 dark:border-orange-800'
                                    : 'bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-800'
                                }`}
                              >
                                {row.gateway}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 dark:text-white">
                            {isEditing ? (
                              <input
                                type="number"
                                value={editDraft.amount}
                                onChange={(e) => setEditDraft({ ...editDraft, amount: e.target.value })}
                                className="w-24 text-right rounded px-2 py-1 border border-indigo-400 bg-white dark:bg-slate-950 text-xs font-mono"
                              />
                            ) : (
                              <>
                                {row.currency === 'BDT' ? '৳' : '$'}
                                {row.amount.toLocaleString()}
                              </>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            {row.status === 'COMPLETED' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                                <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                                <span>COMPLETED</span>
                              </span>
                            ) : row.status === 'FAILED' ? (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-800">
                                  <AlertCircle className="w-3 h-3 text-rose-500" />
                                  <span>FAILED</span>
                                </span>
                                {row.failureReason && (
                                  <p className="text-[10px] text-rose-600 dark:text-rose-400 truncate max-w-xs" title={row.failureReason}>
                                    {row.failureReason}
                                  </p>
                                )}
                              </div>
                            ) : row.status === 'PROCESSING' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-800 animate-pulse">
                                <span className="w-2 h-2 rounded-full bg-indigo-500 animate-ping" />
                                <span>PROCESSING...</span>
                              </span>
                            ) : row.status === 'QUEUED' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-100 dark:bg-cyan-950 text-cyan-800 dark:text-cyan-300 border border-cyan-300 dark:border-cyan-800">
                                <Layers className="w-3 h-3 text-cyan-500" />
                                <span>QUEUED</span>
                              </span>
                            ) : row.isValid ? (
                              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                                <Check className="w-3.5 h-3.5" />
                                <span>Valid &bull; Ready</span>
                              </span>
                            ) : (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1 text-[11px] text-rose-600 dark:text-rose-400 font-bold">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  <span>Invalid</span>
                                </span>
                                <p className="text-[10px] text-rose-500 dark:text-rose-400 max-w-xs" title={row.errors.join('; ')}>
                                  {row.errors.join(', ')}
                                </p>
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-mono text-[11px] text-slate-700 dark:text-slate-300 font-semibold">
                              {row.reference}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate max-w-xs" title={row.note}>
                              {row.note}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right">
                            {isEditing ? (
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => saveEditRow(row.id)}
                                  className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold cursor-pointer"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRowId(null);
                                    setEditDraft(null);
                                  }}
                                  className="px-2 py-1 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-semibold cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : row.status === 'COMPLETED' && row.createdTransaction ? (
                              <div className="flex items-center justify-end gap-1.5">
                                <span
                                  className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400 font-bold truncate max-w-[90px]"
                                  title={row.trxId}
                                >
                                  {row.trxId}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setQrModalTx(row.createdTransaction!)}
                                  className="p-1 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-200 cursor-pointer"
                                  title="Generate Verification QR Code"
                                >
                                  <QrCode className="w-3.5 h-3.5" />
                                </button>
                                {onOpenInvoice && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenInvoice(row.createdTransaction!)}
                                    className="p-1 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-200 cursor-pointer"
                                    title="Download PDF Invoice"
                                  >
                                    <FileText className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            ) : (
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  disabled={isExecuting}
                                  onClick={() => startEditRow(row)}
                                  className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 dark:hover:bg-indigo-950 text-slate-600 dark:text-slate-300 hover:text-indigo-600 transition cursor-pointer disabled:opacity-40"
                                  title="Edit payee details"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={isExecuting}
                                  onClick={() => handleDeleteRow(row.id)}
                                  className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-100 dark:hover:bg-rose-950 text-slate-500 hover:text-rose-600 transition cursor-pointer disabled:opacity-40"
                                  title="Remove row"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Table Footer */}
            <div className="p-3 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                <span>
                  {lang === 'bn'
                    ? `মোট ${rows.length}টি রেকর্ডের মধ্যে ${filteredRows.length}টি প্রদর্শিত হচ্ছে`
                    : `Displaying ${filteredRows.length} of ${rows.length} parsed payee records`}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[11px] font-mono">
                  Batch Idempotency: Protected &bull; Concurrency: {concurrency}x
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Scannable QR Verification Modal for completed batch payouts */}
      <TransactionQrModal
        isOpen={!!qrModalTx}
        onClose={() => setQrModalTx(null)}
        transaction={qrModalTx}
        lang={lang}
      />
    </div>
  );
};
