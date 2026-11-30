// components/print/ttd-editor-modal.tsx
// Editor tanda tangan: upload gambar + geser posisi X/Y + ukuran, dengan preview live.
// Dipakai rapor (TTD pimpinan & wali kelas) dan surat kehadiran pengajar.

'use client'

import { useEffect, useState } from 'react'
import type React from 'react'
import { Loader2, Save, Upload, X } from 'lucide-react'
import { toast } from 'sonner'

export type TtdValue = { url: string; x: number; y: number; w: number; nama?: string }

// Re-encode gambar lewat canvas -> PNG (jaga transparansi) + perkecil.
// Hasilkan base64 bersih & kecil, hindari file mentah besar yang gagal upload.
export const reencodeToPng = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = e => {
      const img = new window.Image()
      img.onload = () => {
        const maxW = 700
        const ratio = Math.min(maxW / img.width, 1)
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(img.width * ratio))
        canvas.height = Math.max(1, Math.round(img.height * ratio))
        const ctx = canvas.getContext('2d')
        if (!ctx) return reject(new Error('Canvas tidak didukung.'))
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/png'))
      }
      img.onerror = reject
      img.src = e.target?.result as string
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })

// Editor TTD: upload gambar + geser posisi X/Y + ukuran, dengan preview live.
export function TtdEditorModal({
  open,
  title,
  subtitle,
  previewName,
  initial,
  editableName = false,
  nameLabel = 'Nama Pimpinan',
  uploadFolder = 'ttd-rapor',
  onClose,
  onSave,
}: {
  open: boolean
  title: string
  subtitle: string
  previewName: string
  initial: TtdValue
  editableName?: boolean
  nameLabel?: string
  uploadFolder?: string
  onClose: () => void
  onSave: (v: TtdValue) => Promise<void>
}) {
  const [form, setForm] = useState<TtdValue>(initial)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)

  // Reset form tiap modal dibuka.
  useEffect(() => {
    if (open) setForm(initial)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null

  const set = (patch: Partial<TtdValue>) => setForm(prev => ({ ...prev, ...patch }))

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      toast.error('File harus berupa gambar.')
      return
    }
    setUploading(true)
    try {
      const base64 = await reencodeToPng(file)
      const res = await fetch('/api/upload-foto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base64, folder: uploadFolder, filenamePrefix: 'ttd' }),
      })
      const data = await res.json()
      if (data?.url) {
        set({ url: data.url })
        toast.success('Tanda tangan terupload.')
      } else {
        toast.error(data?.error || 'Gagal upload.')
      }
    } catch {
      toast.error('Gagal upload tanda tangan.')
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const save = async () => {
    setSaving(true)
    try {
      await onSave(form)
    } finally {
      setSaving(false)
    }
  }

  const ttdImgStyle: React.CSSProperties = {
    position: 'absolute',
    left: '50%',
    bottom: '24px',
    transform: `translate(calc(-50% + ${form.x}px), ${form.y}px)`,
    width: `${form.w}px`,
    height: 'auto',
    zIndex: 10,
    pointerEvents: 'none',
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm print:hidden">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between border-b bg-slate-50 px-5 py-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{title}</p>
            <h2 className="text-lg font-bold text-slate-800">{previewName}</h2>
            <p className="text-xs text-slate-500">{subtitle}</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-white hover:text-slate-700" aria-label="Tutup modal">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* Preview */}
          <div className="relative mx-auto flex h-[130px] w-[240px] flex-col justify-end overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-50 text-center">
            {form.url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={form.url} alt="Preview TTD" style={ttdImgStyle} />
            ) : null}
            <p className="z-[1] border-t border-black pt-[2px] text-[11px] font-bold uppercase">{(editableName ? form.nama : previewName) || 'Nama'}</p>
          </div>

          {editableName && (
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-500">{nameLabel}</label>
              <input
                value={form.nama ?? ''}
                onChange={e => set({ nama: e.target.value })}
                placeholder="Nama lengkap pimpinan"
                className="w-full rounded-lg border border-slate-200 p-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          )}

          {/* Upload */}
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50">
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {form.url ? 'Ganti Gambar Tanda Tangan' : 'Upload Gambar Tanda Tangan'}
            <input type="file" accept="image/*" className="hidden" onChange={handleFile} disabled={uploading} />
          </label>

          {/* Sliders */}
          <div>
            <div className="mb-1 flex justify-between text-xs font-bold text-slate-500">
              <span>Geser Horizontal (X)</span><span>{form.x}px</span>
            </div>
            <input type="range" min={-180} max={180} value={form.x} onChange={e => set({ x: Number(e.target.value) })} className="w-full accent-blue-600" />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-xs font-bold text-slate-500">
              <span>Geser Vertikal (Y)</span><span>{form.y}px</span>
            </div>
            <input type="range" min={-140} max={140} value={form.y} onChange={e => set({ y: Number(e.target.value) })} className="w-full accent-blue-600" />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-xs font-bold text-slate-500">
              <span>Ukuran (Lebar)</span><span>{form.w}px</span>
            </div>
            <input type="range" min={30} max={240} value={form.w} onChange={e => set({ w: Number(e.target.value) })} className="w-full accent-blue-600" />
          </div>
        </div>

        <div className="flex justify-end gap-3 border-t bg-slate-50 px-5 py-4">
          <button onClick={onClose} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100">
            Batal
          </button>
          <button onClick={save} disabled={saving || uploading} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Simpan
          </button>
        </div>
      </div>
    </div>
  )
}
