import { execute, query, queryOne } from '@/lib/db'
import { getSession, hasAnyRole, hasRole, isAdmin, isDemo, type SessionUser } from '@/lib/auth/session'

export type GuruKelasAccessRow = {
  id: string
  nama_kelas: string
  marhalah_id: number | null
  marhalah_nama: string | null
  tahun_ajaran_id: number | null
  tahun_ajaran_nama: string | null
}

let guruFeatureSchemaReady: Promise<void> | null = null

export const HAFALAN_TYPES = [
  { key: 'quran', label: "Hafalan Al-Qur'an" },
  { key: 'hadits', label: 'Hafalan Hadits' },
  { key: 'jurumiyah', label: 'Hafalan Jurumiyah' },
  { key: 'amtsilah', label: 'Hafalan Amtsilah' },
] as const

export type HafalanType = typeof HAFALAN_TYPES[number]['key']

export const QURAN_SURAHS = [
  { number: 1, name: 'Al-Fatihah', ayahCount: 7 },
  { number: 2, name: 'Al-Baqarah', ayahCount: 286 },
  { number: 3, name: 'Ali Imran', ayahCount: 200 },
  { number: 4, name: 'An-Nisa', ayahCount: 176 },
  { number: 5, name: "Al-Ma'idah", ayahCount: 120 },
  { number: 6, name: "Al-An'am", ayahCount: 165 },
  { number: 7, name: "Al-A'raf", ayahCount: 206 },
  { number: 8, name: 'Al-Anfal', ayahCount: 75 },
  { number: 9, name: 'At-Taubah', ayahCount: 129 },
  { number: 10, name: 'Yunus', ayahCount: 109 },
  { number: 11, name: 'Hud', ayahCount: 123 },
  { number: 12, name: 'Yusuf', ayahCount: 111 },
  { number: 13, name: "Ar-Ra'd", ayahCount: 43 },
  { number: 14, name: 'Ibrahim', ayahCount: 52 },
  { number: 15, name: 'Al-Hijr', ayahCount: 99 },
  { number: 16, name: 'An-Nahl', ayahCount: 128 },
  { number: 17, name: 'Al-Isra', ayahCount: 111 },
  { number: 18, name: 'Al-Kahf', ayahCount: 110 },
  { number: 19, name: 'Maryam', ayahCount: 98 },
  { number: 20, name: 'Taha', ayahCount: 135 },
  { number: 21, name: 'Al-Anbiya', ayahCount: 112 },
  { number: 22, name: 'Al-Hajj', ayahCount: 78 },
  { number: 23, name: "Al-Mu'minun", ayahCount: 118 },
  { number: 24, name: 'An-Nur', ayahCount: 64 },
  { number: 25, name: 'Al-Furqan', ayahCount: 77 },
  { number: 26, name: "Ash-Shu'ara", ayahCount: 227 },
  { number: 27, name: 'An-Naml', ayahCount: 93 },
  { number: 28, name: 'Al-Qasas', ayahCount: 88 },
  { number: 29, name: 'Al-Ankabut', ayahCount: 69 },
  { number: 30, name: 'Ar-Rum', ayahCount: 60 },
  { number: 31, name: 'Luqman', ayahCount: 34 },
  { number: 32, name: 'As-Sajdah', ayahCount: 30 },
  { number: 33, name: 'Al-Ahzab', ayahCount: 73 },
  { number: 34, name: 'Saba', ayahCount: 54 },
  { number: 35, name: 'Fatir', ayahCount: 45 },
  { number: 36, name: 'Yasin', ayahCount: 83 },
  { number: 37, name: 'As-Saffat', ayahCount: 182 },
  { number: 38, name: 'Sad', ayahCount: 88 },
  { number: 39, name: 'Az-Zumar', ayahCount: 75 },
  { number: 40, name: 'Ghafir', ayahCount: 85 },
  { number: 41, name: 'Fussilat', ayahCount: 54 },
  { number: 42, name: 'Ash-Shura', ayahCount: 53 },
  { number: 43, name: 'Az-Zukhruf', ayahCount: 89 },
  { number: 44, name: 'Ad-Dukhan', ayahCount: 59 },
  { number: 45, name: 'Al-Jathiyah', ayahCount: 37 },
  { number: 46, name: 'Al-Ahqaf', ayahCount: 35 },
  { number: 47, name: 'Muhammad', ayahCount: 38 },
  { number: 48, name: 'Al-Fath', ayahCount: 29 },
  { number: 49, name: 'Al-Hujurat', ayahCount: 18 },
  { number: 50, name: 'Qaf', ayahCount: 45 },
  { number: 51, name: 'Adh-Dhariyat', ayahCount: 60 },
  { number: 52, name: 'At-Tur', ayahCount: 49 },
  { number: 53, name: 'An-Najm', ayahCount: 62 },
  { number: 54, name: 'Al-Qamar', ayahCount: 55 },
  { number: 55, name: 'Ar-Rahman', ayahCount: 78 },
  { number: 56, name: "Al-Waqi'ah", ayahCount: 96 },
  { number: 57, name: 'Al-Hadid', ayahCount: 29 },
  { number: 58, name: 'Al-Mujadilah', ayahCount: 22 },
  { number: 59, name: 'Al-Hashr', ayahCount: 24 },
  { number: 60, name: 'Al-Mumtahanah', ayahCount: 13 },
  { number: 61, name: 'As-Saff', ayahCount: 14 },
  { number: 62, name: "Al-Jumu'ah", ayahCount: 11 },
  { number: 63, name: 'Al-Munafiqun', ayahCount: 11 },
  { number: 64, name: 'At-Taghabun', ayahCount: 18 },
  { number: 65, name: 'At-Talaq', ayahCount: 12 },
  { number: 66, name: 'At-Tahrim', ayahCount: 12 },
  { number: 67, name: 'Al-Mulk', ayahCount: 30 },
  { number: 68, name: 'Al-Qalam', ayahCount: 52 },
  { number: 69, name: 'Al-Haqqah', ayahCount: 52 },
  { number: 70, name: "Al-Ma'arij", ayahCount: 44 },
  { number: 71, name: 'Nuh', ayahCount: 28 },
  { number: 72, name: 'Al-Jinn', ayahCount: 28 },
  { number: 73, name: 'Al-Muzzammil', ayahCount: 20 },
  { number: 74, name: 'Al-Muddaththir', ayahCount: 56 },
  { number: 75, name: 'Al-Qiyamah', ayahCount: 40 },
  { number: 76, name: 'Al-Insan', ayahCount: 31 },
  { number: 77, name: 'Al-Mursalat', ayahCount: 50 },
  { number: 78, name: 'An-Naba', ayahCount: 40 },
  { number: 79, name: "An-Nazi'at", ayahCount: 46 },
  { number: 80, name: 'Abasa', ayahCount: 42 },
  { number: 81, name: 'At-Takwir', ayahCount: 29 },
  { number: 82, name: 'Al-Infitar', ayahCount: 19 },
  { number: 83, name: 'Al-Mutaffifin', ayahCount: 36 },
  { number: 84, name: 'Al-Inshiqaq', ayahCount: 25 },
  { number: 85, name: 'Al-Buruj', ayahCount: 22 },
  { number: 86, name: 'At-Tariq', ayahCount: 17 },
  { number: 87, name: "Al-A'la", ayahCount: 19 },
  { number: 88, name: 'Al-Ghashiyah', ayahCount: 26 },
  { number: 89, name: 'Al-Fajr', ayahCount: 30 },
  { number: 90, name: 'Al-Balad', ayahCount: 20 },
  { number: 91, name: 'Ash-Shams', ayahCount: 15 },
  { number: 92, name: 'Al-Lail', ayahCount: 21 },
  { number: 93, name: 'Ad-Duha', ayahCount: 11 },
  { number: 94, name: 'Ash-Sharh', ayahCount: 8 },
  { number: 95, name: 'At-Tin', ayahCount: 8 },
  { number: 96, name: 'Al-Alaq', ayahCount: 19 },
  { number: 97, name: 'Al-Qadr', ayahCount: 5 },
  { number: 98, name: 'Al-Bayyinah', ayahCount: 8 },
  { number: 99, name: 'Az-Zalzalah', ayahCount: 8 },
  { number: 100, name: 'Al-Adiyat', ayahCount: 11 },
  { number: 101, name: "Al-Qari'ah", ayahCount: 11 },
  { number: 102, name: 'At-Takathur', ayahCount: 8 },
  { number: 103, name: 'Al-Asr', ayahCount: 3 },
  { number: 104, name: 'Al-Humazah', ayahCount: 9 },
  { number: 105, name: 'Al-Fil', ayahCount: 5 },
  { number: 106, name: 'Quraysh', ayahCount: 4 },
  { number: 107, name: "Al-Ma'un", ayahCount: 7 },
  { number: 108, name: 'Al-Kawthar', ayahCount: 3 },
  { number: 109, name: 'Al-Kafirun', ayahCount: 6 },
  { number: 110, name: 'An-Nasr', ayahCount: 3 },
  { number: 111, name: 'Al-Masad', ayahCount: 5 },
  { number: 112, name: 'Al-Ikhlas', ayahCount: 4 },
  { number: 113, name: 'Al-Falaq', ayahCount: 5 },
  { number: 114, name: 'An-Nas', ayahCount: 6 },
] as const

const QURAN_ARABIC_NAMES = [
  'الفاتحة', 'البقرة', 'آل عمران', 'النساء', 'المائدة', 'الأنعام', 'الأعراف', 'الأنفال', 'التوبة', 'يونس',
  'هود', 'يوسف', 'الرعد', 'إبراهيم', 'الحجر', 'النحل', 'الإسراء', 'الكهف', 'مريم', 'طه',
  'الأنبياء', 'الحج', 'المؤمنون', 'النور', 'الفرقان', 'الشعراء', 'النمل', 'القصص', 'العنكبوت', 'الروم',
  'لقمان', 'السجدة', 'الأحزاب', 'سبأ', 'فاطر', 'يس', 'الصافات', 'ص', 'الزمر', 'غافر',
  'فصلت', 'الشورى', 'الزخرف', 'الدخان', 'الجاثية', 'الأحقاف', 'محمد', 'الفتح', 'الحجرات', 'ق',
  'الذاريات', 'الطور', 'النجم', 'القمر', 'الرحمن', 'الواقعة', 'الحديد', 'المجادلة', 'الحشر', 'الممتحنة',
  'الصف', 'الجمعة', 'المنافقون', 'التغابن', 'الطلاق', 'التحريم', 'الملك', 'القلم', 'الحاقة', 'المعارج',
  'نوح', 'الجن', 'المزمل', 'المدثر', 'القيامة', 'الإنسان', 'المرسلات', 'النبأ', 'النازعات', 'عبس',
  'التكوير', 'الانفطار', 'المطففين', 'الانشقاق', 'البروج', 'الطارق', 'الأعلى', 'الغاشية', 'الفجر', 'البلد',
  'الشمس', 'الليل', 'الضحى', 'الشرح', 'التين', 'العلق', 'القدر', 'البينة', 'الزلزلة', 'العاديات',
  'القارعة', 'التكاثر', 'العصر', 'الهمزة', 'الفيل', 'قريش', 'الماعون', 'الكوثر', 'الكافرون', 'النصر',
  'المسد', 'الإخلاص', 'الفلق', 'الناس',
] as const

const quranArabicByLatinName = new Map(
  QURAN_SURAHS.map((surah, index) => [surah.name.toLowerCase(), QURAN_ARABIC_NAMES[index]])
)

export function getQuranSurahArabicName(surah: { number: number; name: string }) {
  return QURAN_ARABIC_NAMES[surah.number - 1] || surah.name
}

export function displayQuranSurahTitle(title: string) {
  return quranArabicByLatinName.get(String(title || '').toLowerCase()) || title
}

// Batas juz (mushaf Utsmani/Hafs): start..end per juz, akurat termasuk juz yang memotong surah.
export const QURAN_JUZ: { juz: number; startSurah: number; startAyah: number; endSurah: number; endAyah: number }[] = [
  { juz: 1, startSurah: 1, startAyah: 1, endSurah: 2, endAyah: 141 },
  { juz: 2, startSurah: 2, startAyah: 142, endSurah: 2, endAyah: 252 },
  { juz: 3, startSurah: 2, startAyah: 253, endSurah: 3, endAyah: 92 },
  { juz: 4, startSurah: 3, startAyah: 93, endSurah: 4, endAyah: 23 },
  { juz: 5, startSurah: 4, startAyah: 24, endSurah: 4, endAyah: 147 },
  { juz: 6, startSurah: 4, startAyah: 148, endSurah: 5, endAyah: 81 },
  { juz: 7, startSurah: 5, startAyah: 82, endSurah: 6, endAyah: 110 },
  { juz: 8, startSurah: 6, startAyah: 111, endSurah: 7, endAyah: 87 },
  { juz: 9, startSurah: 7, startAyah: 88, endSurah: 8, endAyah: 40 },
  { juz: 10, startSurah: 8, startAyah: 41, endSurah: 9, endAyah: 92 },
  { juz: 11, startSurah: 9, startAyah: 93, endSurah: 11, endAyah: 5 },
  { juz: 12, startSurah: 11, startAyah: 6, endSurah: 12, endAyah: 52 },
  { juz: 13, startSurah: 12, startAyah: 53, endSurah: 14, endAyah: 52 },
  { juz: 14, startSurah: 15, startAyah: 1, endSurah: 16, endAyah: 128 },
  { juz: 15, startSurah: 17, startAyah: 1, endSurah: 18, endAyah: 74 },
  { juz: 16, startSurah: 18, startAyah: 75, endSurah: 20, endAyah: 135 },
  { juz: 17, startSurah: 21, startAyah: 1, endSurah: 22, endAyah: 78 },
  { juz: 18, startSurah: 23, startAyah: 1, endSurah: 25, endAyah: 20 },
  { juz: 19, startSurah: 25, startAyah: 21, endSurah: 27, endAyah: 55 },
  { juz: 20, startSurah: 27, startAyah: 56, endSurah: 29, endAyah: 45 },
  { juz: 21, startSurah: 29, startAyah: 46, endSurah: 33, endAyah: 30 },
  { juz: 22, startSurah: 33, startAyah: 31, endSurah: 36, endAyah: 27 },
  { juz: 23, startSurah: 36, startAyah: 28, endSurah: 39, endAyah: 31 },
  { juz: 24, startSurah: 39, startAyah: 32, endSurah: 41, endAyah: 46 },
  { juz: 25, startSurah: 41, startAyah: 47, endSurah: 45, endAyah: 37 },
  { juz: 26, startSurah: 46, startAyah: 1, endSurah: 51, endAyah: 30 },
  { juz: 27, startSurah: 51, startAyah: 31, endSurah: 57, endAyah: 29 },
  { juz: 28, startSurah: 58, startAyah: 1, endSurah: 66, endAyah: 12 },
  { juz: 29, startSurah: 67, startAyah: 1, endSurah: 77, endAyah: 50 },
  { juz: 30, startSurah: 78, startAyah: 1, endSurah: 114, endAyah: 6 },
]

export function isHafalanType(value: string): value is HafalanType {
  return HAFALAN_TYPES.some(type => type.key === value)
}

export async function ensureGuruFeatureSchema() {
  guruFeatureSchemaReady ??= ensureGuruFeatureSchemaOnce().catch(error => {
    guruFeatureSchemaReady = null
    throw error
  })
  await guruFeatureSchemaReady
}

async function ensureGuruFeatureSchemaOnce() {
  // On cold Workers, inspect metadata once instead of replaying DDL, failed
  // ALTERs and data backfills on the page's critical path. Keep the legacy
  // bootstrap below for databases that have not received migrations 0076–0080.
  const schema = await queryOne<{ ready: number }>(`
    SELECT (
      (SELECT COUNT(*) FROM sqlite_master WHERE (
        (type = 'table' AND name IN (
          'nilai_harian_sesi', 'nilai_harian_detail', 'hafalan_paket',
          'hafalan_paket_marhalah', 'hafalan_bab', 'hafalan_blok', 'hafalan_progress'
        ))
        OR (type = 'index' AND name IN (
          'idx_nilai_harian_sesi_kelas', 'idx_nilai_harian_detail_sesi',
          'idx_hafalan_paket_lookup', 'idx_hafalan_paket_marhalah_lookup',
          'idx_hafalan_bab_lookup', 'idx_hafalan_bab_paket', 'idx_hafalan_bab_parent',
          'idx_hafalan_blok_bab', 'idx_hafalan_blok_ref',
          'idx_hafalan_progress_riwayat', 'idx_hafalan_progress_santri', 'idx_hafalan_progress_scope'
        ))
      )) = 19
      AND (SELECT COUNT(*) FROM pragma_table_info('hafalan_bab')
        WHERE name IN ('parent_id', 'paket_id')) = 2
      AND (SELECT COUNT(*) FROM pragma_table_info('hafalan_blok') WHERE name = 'ref') = 1
      AND (SELECT COUNT(*) FROM pragma_table_info('hafalan_progress')
        WHERE name IN ('santri_id', 'kelas_id', 'marhalah_id', 'highlight')) = 4
    ) AS ready
  `)
  if (schema?.ready === 1) return

  await execute(`
    CREATE TABLE IF NOT EXISTS nilai_harian_sesi (
      id TEXT PRIMARY KEY,
      kelas_id TEXT NOT NULL REFERENCES kelas(id) ON DELETE CASCADE,
      kitab_id INTEGER REFERENCES kitab(id),
      mapel_id INTEGER REFERENCES mapel(id),
      guru_id INTEGER REFERENCES data_guru(id),
      tahun_ajaran_id INTEGER REFERENCES tahun_ajaran(id),
      tanggal TEXT NOT NULL,
      nama_sesi TEXT NOT NULL,
      kkm INTEGER NOT NULL DEFAULT 0,
      deskripsi TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `)
  await execute(`
    CREATE TABLE IF NOT EXISTS nilai_harian_detail (
      id TEXT PRIMARY KEY,
      sesi_id TEXT NOT NULL REFERENCES nilai_harian_sesi(id) ON DELETE CASCADE,
      riwayat_pendidikan_id TEXT NOT NULL REFERENCES riwayat_pendidikan(id) ON DELETE CASCADE,
      nilai INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(sesi_id, riwayat_pendidikan_id)
    )
  `)
  await execute(`
    CREATE TABLE IF NOT EXISTS hafalan_paket (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      jenis TEXT NOT NULL,
      nama TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(jenis, nama)
    )
  `)
  await execute(`
    CREATE TABLE IF NOT EXISTS hafalan_paket_marhalah (
      paket_id INTEGER NOT NULL REFERENCES hafalan_paket(id) ON DELETE CASCADE,
      marhalah_id INTEGER NOT NULL REFERENCES marhalah(id) ON DELETE CASCADE,
      jenis TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (paket_id, marhalah_id),
      UNIQUE(jenis, marhalah_id)
    )
  `)
  await execute(`
    CREATE TABLE IF NOT EXISTS hafalan_bab (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      jenis TEXT NOT NULL,
      marhalah_id INTEGER NOT NULL REFERENCES marhalah(id),
      paket_id INTEGER REFERENCES hafalan_paket(id),
      parent_id INTEGER REFERENCES hafalan_bab(id) ON DELETE CASCADE,
      judul TEXT NOT NULL,
      urutan INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `)
  await execute(`
    CREATE TABLE IF NOT EXISTS hafalan_blok (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bab_id INTEGER NOT NULL REFERENCES hafalan_bab(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      deskripsi TEXT,
      urutan INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `)
  await execute(`
    CREATE TABLE IF NOT EXISTS hafalan_progress (
      id TEXT PRIMARY KEY,
      blok_id INTEGER NOT NULL REFERENCES hafalan_blok(id) ON DELETE CASCADE,
      riwayat_pendidikan_id TEXT NOT NULL REFERENCES riwayat_pendidikan(id) ON DELETE CASCADE,
      santri_id TEXT REFERENCES santri(id),
      kelas_id TEXT REFERENCES kelas(id),
      marhalah_id INTEGER REFERENCES marhalah(id),
      guru_id INTEGER REFERENCES data_guru(id),
      status TEXT NOT NULL DEFAULT 'hafal',
      tanggal_setor TEXT NOT NULL DEFAULT (date('now')),
      updated_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(blok_id, riwayat_pendidikan_id)
    )
  `)
  await execute('CREATE INDEX IF NOT EXISTS idx_nilai_harian_sesi_kelas_kitab ON nilai_harian_sesi(kelas_id, kitab_id, tanggal)')
  await execute('CREATE INDEX IF NOT EXISTS idx_nilai_harian_sesi_kelas ON nilai_harian_sesi(kelas_id, mapel_id, tanggal)')
  await execute('CREATE INDEX IF NOT EXISTS idx_nilai_harian_detail_sesi ON nilai_harian_detail(sesi_id)')
  try {
    await execute('ALTER TABLE hafalan_bab ADD COLUMN parent_id INTEGER REFERENCES hafalan_bab(id) ON DELETE CASCADE')
  } catch (error: any) {
    if (!String(error?.message || '').toLowerCase().includes('duplicate column name')) {
      throw error
    }
  }
  try {
    await execute('ALTER TABLE hafalan_bab ADD COLUMN paket_id INTEGER REFERENCES hafalan_paket(id)')
  } catch (error: any) {
    if (!String(error?.message || '').toLowerCase().includes('duplicate column name')) {
      throw error
    }
  }
  for (const alterSql of [
    'ALTER TABLE hafalan_progress ADD COLUMN santri_id TEXT REFERENCES santri(id)',
    'ALTER TABLE hafalan_progress ADD COLUMN kelas_id TEXT REFERENCES kelas(id)',
    'ALTER TABLE hafalan_progress ADD COLUMN marhalah_id INTEGER REFERENCES marhalah(id)',
    'ALTER TABLE hafalan_blok ADD COLUMN ref TEXT',
    'ALTER TABLE hafalan_progress ADD COLUMN highlight TEXT',
  ]) {
    try {
      await execute(alterSql)
    } catch (error: any) {
      if (!String(error?.message || '').toLowerCase().includes('duplicate column name')) {
        throw error
      }
    }
  }
  await execute(`
    UPDATE hafalan_blok
    SET ref = 'quran:'
      || (SELECT hb.urutan FROM hafalan_bab hb WHERE hb.id = hafalan_blok.bab_id)
      || ':' || hafalan_blok.urutan
    WHERE ref IS NULL
      AND (SELECT hb.jenis FROM hafalan_bab hb WHERE hb.id = hafalan_blok.bab_id) = 'quran'
  `)
  await execute(`
    UPDATE hafalan_progress
    SET santri_id = (
        SELECT rp.santri_id
        FROM riwayat_pendidikan rp
        WHERE rp.id = hafalan_progress.riwayat_pendidikan_id
        LIMIT 1
      ),
      kelas_id = (
        SELECT rp.kelas_id
        FROM riwayat_pendidikan rp
        WHERE rp.id = hafalan_progress.riwayat_pendidikan_id
        LIMIT 1
      ),
      marhalah_id = (
        SELECT k.marhalah_id
        FROM riwayat_pendidikan rp
        JOIN kelas k ON k.id = rp.kelas_id
        WHERE rp.id = hafalan_progress.riwayat_pendidikan_id
        LIMIT 1
      )
    WHERE santri_id IS NULL
  `)
  await execute(`
    INSERT OR IGNORE INTO hafalan_paket (jenis, nama)
    SELECT DISTINCT hb.jenis, COALESCE(m.nama, 'Marhalah ' || hb.marhalah_id)
    FROM hafalan_bab hb
    LEFT JOIN marhalah m ON m.id = hb.marhalah_id
    WHERE hb.paket_id IS NULL
  `)
  await execute(`
    INSERT OR IGNORE INTO hafalan_paket_marhalah (paket_id, marhalah_id, jenis)
    SELECT hp.id, hb.marhalah_id, hb.jenis
    FROM hafalan_bab hb
    JOIN marhalah m ON m.id = hb.marhalah_id
    JOIN hafalan_paket hp ON hp.jenis = hb.jenis AND hp.nama = m.nama
    WHERE hb.paket_id IS NULL
    GROUP BY hp.id, hb.marhalah_id, hb.jenis
  `)
  await execute(`
    UPDATE hafalan_bab
    SET paket_id = (
      SELECT hp.id
      FROM hafalan_paket hp
      JOIN marhalah m ON m.id = hafalan_bab.marhalah_id
      WHERE hp.jenis = hafalan_bab.jenis
        AND hp.nama = m.nama
      LIMIT 1
    )
    WHERE paket_id IS NULL
  `)
  await execute('CREATE INDEX IF NOT EXISTS idx_hafalan_paket_lookup ON hafalan_paket(jenis, is_active, nama)')
  await execute('CREATE INDEX IF NOT EXISTS idx_hafalan_paket_marhalah_lookup ON hafalan_paket_marhalah(jenis, marhalah_id)')
  await execute('CREATE INDEX IF NOT EXISTS idx_hafalan_bab_lookup ON hafalan_bab(jenis, marhalah_id, is_active, urutan)')
  await execute('CREATE INDEX IF NOT EXISTS idx_hafalan_bab_paket ON hafalan_bab(paket_id, jenis, is_active, urutan)')
  await execute('CREATE INDEX IF NOT EXISTS idx_hafalan_bab_parent ON hafalan_bab(parent_id)')
  await execute('CREATE INDEX IF NOT EXISTS idx_hafalan_blok_bab ON hafalan_blok(bab_id, is_active, urutan)')
  await execute('CREATE INDEX IF NOT EXISTS idx_hafalan_blok_ref ON hafalan_blok(ref)')
  await execute('CREATE INDEX IF NOT EXISTS idx_hafalan_progress_riwayat ON hafalan_progress(riwayat_pendidikan_id)')
  await execute('CREATE INDEX IF NOT EXISTS idx_hafalan_progress_santri ON hafalan_progress(santri_id, blok_id)')
  await execute('CREATE INDEX IF NOT EXISTS idx_hafalan_progress_scope ON hafalan_progress(marhalah_id, kelas_id)')
  await execute(`
    INSERT OR IGNORE INTO fitur_akses (group_name, title, href, icon, roles, is_active, urutan, is_bottomnav, bottomnav_urutan)
    VALUES
      ('Akademik', 'Nilai Harian', '/dashboard/guru/nilai-harian', 'BookOpen', '["admin","sekpen","akademik","guru"]', 1, 8, 1, 3),
      ('Nilai & Rapor', 'Absensi', '/dashboard/guru/absensi', 'CalendarCheck', '["admin","sekpen","akademik","guru"]', 1, 5, 0, 0),
      ('Akademik', 'Hafalan', '/dashboard/guru/hafalan', 'ClipboardCheck', '["admin","sekpen","akademik","guru"]', 1, 9, 1, 4),
      ('Master Data', 'Master Hafalan', '/dashboard/master/hafalan', 'Database', '["admin"]', 1, 11, 0, 0)
  `)
}

export async function getGuruIdForSession(session: SessionUser | null): Promise<number | null> {
  if (!session) return null
  const row = await queryOne<{ source_type: string | null; source_ref_id: string | null }>(
    'SELECT source_type, source_ref_id FROM users WHERE id = ?',
    [session.id]
  )
  if (row?.source_type !== 'guru') return null
  const guruId = Number(row.source_ref_id)
  return Number.isFinite(guruId) && guruId > 0 ? guruId : null
}

export async function getAccessibleKelasForSession(session?: SessionUser | null): Promise<GuruKelasAccessRow[]> {
  await ensureGuruFeatureSchema()
  const activeSession = session ?? await getSession()
  if (!activeSession) return []

  const own = await getOwnKelasIds(activeSession, { activeOnly: true })
  if (own === null) {
    const rows = await query<GuruKelasAccessRow>(`
      SELECT k.id, k.nama_kelas, k.marhalah_id, m.nama AS marhalah_nama,
             k.tahun_ajaran_id, ta.nama AS tahun_ajaran_nama
      FROM kelas k
      JOIN tahun_ajaran ta ON ta.id = k.tahun_ajaran_id AND ta.is_active = 1
      LEFT JOIN marhalah m ON m.id = k.marhalah_id
    `)
    return sortKelasNaturally(rows)
  }
  if (own.length === 0) return []

  const ph = own.map(() => '?').join(',')
  const rows = await query<GuruKelasAccessRow>(`
    SELECT k.id, k.nama_kelas, k.marhalah_id, m.nama AS marhalah_nama,
           k.tahun_ajaran_id, ta.nama AS tahun_ajaran_nama
    FROM kelas k
    JOIN tahun_ajaran ta ON ta.id = k.tahun_ajaran_id AND ta.is_active = 1
    LEFT JOIN marhalah m ON m.id = k.marhalah_id
    WHERE k.id IN (${ph})
    ORDER BY k.nama_kelas
  `, own)
  return sortKelasNaturally(rows)
}

// Kelas milik user (guru/wali_kelas): gabungan kelas yang diajar
// (kelas_jadwal_guru_mingguan / guru_shubuh-ashar-maghrib) + kelas walinya.
// Kembali null bila unrestricted (admin/sekpen/akademik => semua kelas),
// array string id kelas bila dibatasi.
export async function getOwnKelasIds(
  session: SessionUser | null,
  opts?: { tahunAjaranId?: number | null; activeOnly?: boolean }
): Promise<string[] | null> {
  if (!session) return null
  await ensureGuruFeatureSchema()
  if (isAdmin(session) || hasAnyRole(session, ['sekpen', 'akademik'])) return null

  const guruId = await getGuruIdForSession(session)
  const taJoin = opts?.activeOnly
    ? 'JOIN tahun_ajaran ta ON ta.id = k.tahun_ajaran_id AND ta.is_active = 1'
    : ''
  const taWhere = opts?.tahunAjaranId != null ? 'AND k.tahun_ajaran_id = ?' : ''
  const taParams = opts?.tahunAjaranId != null ? [opts.tahunAjaranId] : []

  if (!guruId) {
    if (!hasRole(session, 'wali_kelas') || !session.id) return []
    const rows = await query<{ id: string }>(`
      SELECT k.id
      FROM kelas k ${taJoin}
      WHERE k.wali_kelas_id = ?
        ${taWhere}
    `, [session.id, ...taParams])
    return rows.map(r => String(r.id))
  }

  const rows = await query<{ id: string }>(`
    SELECT DISTINCT k.id
    FROM kelas k ${taJoin}
    LEFT JOIN kelas_jadwal_guru_mingguan kj ON kj.kelas_id = k.id AND kj.guru_id = ?
    WHERE (kj.id IS NOT NULL
       OR k.guru_shubuh_id = ?
       OR k.guru_ashar_id = ?
       OR k.guru_maghrib_id = ?
       OR k.wali_kelas_id = ?)
      ${taWhere}
  `, [guruId, guruId, guruId, guruId, session.id, ...taParams])
  return rows.map(r => String(r.id))
}

function sortKelasNaturally(rows: GuruKelasAccessRow[]) {
  return [...rows].sort((a, b) =>
    a.nama_kelas.localeCompare(b.nama_kelas, undefined, { numeric: true, sensitivity: 'base' })
  )
}

export async function canAccessKelas(session: SessionUser | null, kelasId: string) {
  if (!session || !kelasId) return false
  const own = await getOwnKelasIds(session, { activeOnly: true })
  if (own === null) return true
  return own.includes(String(kelasId))
}

// Scope SQL untuk membatasi data santri ke kelas milik user (guru/wali_kelas).
// Hanya berlaku untuk role guru/wali_kelas (bukan admin/demo/pengurus_asrama/dll).
// - condition kosong => unrestricted (semua santri)
// - condition '1 = 0' => tidak boleh melihat santri apa pun (tidak punya kelas)
export async function getSantriKelasScopeForSession(
  session?: SessionUser | null,
  tableAlias = 'santri'
): Promise<{
  condition: string
  params: string[]
  kelasIds: string[] | null
}> {
  const activeSession = session ?? await getSession()
  if (!activeSession) return { condition: '', params: [], kelasIds: null }
  if (isAdmin(activeSession) || isDemo(activeSession)) return { condition: '', params: [], kelasIds: null }

  // Hanya batasi jika rolenya MURNI guru / wali_kelas (tidak ada role lain)
  const baseRoles = activeSession.roles ?? []
  const isOnlyGuruWali = baseRoles.length > 0 && baseRoles.every(r => r === 'guru' || r === 'wali_kelas')
  if (!isOnlyGuruWali) return { condition: '', params: [], kelasIds: null }

  const own = await getOwnKelasIds(activeSession, { activeOnly: true })
  if (own === null) return { condition: '', params: [], kelasIds: null }
  if (own.length === 0) return { condition: '1 = 0', params: [], kelasIds: [] }

  const ph = own.map(() => '?').join(',')
  return {
    condition: `${tableAlias}.id IN (SELECT rp2.santri_id FROM riwayat_pendidikan rp2 WHERE rp2.kelas_id IN (${ph}) AND lower(trim(COALESCE(rp2.status_riwayat, 'aktif'))) IN ('aktif', 'active', ''))`,
    params: own,
    kelasIds: own,
  }
}

export async function getSantriForKelas(kelasId: string) {
  const rows = await query<{ riwayat_id: string; santri_id: string; nis: string | null; nama: string; asrama: string | null; kamar: string | null }>(`
    SELECT rp.id AS riwayat_id, s.id AS santri_id, s.nis, s.nama_lengkap AS nama,
           s.asrama, s.kamar
    FROM riwayat_pendidikan rp
    JOIN santri s ON s.id = rp.santri_id
    WHERE rp.kelas_id = ?
      AND lower(trim(COALESCE(s.status_global, 'aktif'))) NOT IN ('arsip', 'alumni', 'keluar')
      AND (
        lower(trim(COALESCE(rp.status_riwayat, 'aktif'))) IN ('aktif', 'active', '')
        OR NOT EXISTS (
          SELECT 1
          FROM riwayat_pendidikan active_rp
          JOIN santri active_s ON active_s.id = active_rp.santri_id
          WHERE active_rp.kelas_id = rp.kelas_id
            AND lower(trim(COALESCE(active_rp.status_riwayat, 'aktif'))) IN ('aktif', 'active', '')
            AND lower(trim(COALESCE(active_s.status_global, 'aktif'))) NOT IN ('arsip', 'alumni', 'keluar')
        )
      )
    ORDER BY s.nama_lengkap
  `, [kelasId])
  if (rows.length > 0) return rows

  return query<{ riwayat_id: string; santri_id: string; nis: string | null; nama: string; asrama: string | null; kamar: string | null }>(`
    SELECT rp.id AS riwayat_id, s.id AS santri_id, s.nis, s.nama_lengkap AS nama,
           s.asrama, s.kamar
    FROM riwayat_pendidikan rp
    JOIN santri s ON s.id = rp.santri_id
    WHERE rp.kelas_id = ?
      AND lower(trim(COALESCE(s.status_global, 'aktif'))) NOT IN ('arsip', 'alumni', 'keluar')
    ORDER BY s.nama_lengkap
  `, [kelasId])
}
