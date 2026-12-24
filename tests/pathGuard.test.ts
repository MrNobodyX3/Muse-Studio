import path from 'path'
import { describe, expect, it } from 'vitest'
import {
  isWindowsReservedName,
  PathGuardError,
  resolveSafeProjectPath,
  sanitizeFileName,
  toProjectRelativePath,
  validateSubfolderName,
  WINDOWS_RESERVED_NAMES
} from '../src/main/workspace/pathGuard'

const PROJECT_ROOT = path.resolve('C:/Projects/MuseDemo')

describe('pathGuard', () => {
  describe('isWindowsReservedName', () => {
    it('flags all canonical Windows reserved device names case-insensitively', () => {
      for (const name of WINDOWS_RESERVED_NAMES) {
        expect(isWindowsReservedName(name)).toBe(true)
        expect(isWindowsReservedName(name.toLowerCase())).toBe(true)
        expect(isWindowsReservedName(`${name}.txt`)).toBe(true)
        expect(isWindowsReservedName(`${name.toLowerCase()}.json`)).toBe(true)
        expect(isWindowsReservedName(`  ${name}  `)).toBe(true)
      }
    })

    it('allows normal names that only start with a reserved prefix', () => {
      expect(isWindowsReservedName('CONSOLE')).toBe(false)
      expect(isWindowsReservedName('printer.png')).toBe(false)
      expect(isWindowsReservedName('auxiliary')).toBe(false)
      expect(isWindowsReservedName('nullable.json')).toBe(false)
      expect(isWindowsReservedName('COM10')).toBe(false)
      expect(isWindowsReservedName('LPT0')).toBe(false)
      expect(isWindowsReservedName('')).toBe(false)
    })
  })

  describe('resolveSafeProjectPath', () => {
    it('resolves valid nested relative subpaths inside project root', () => {
      const target1 = resolveSafeProjectPath(PROJECT_ROOT, 'outputs/images/hero.png')
      expect(target1).toBe(path.resolve(PROJECT_ROOT, 'outputs', 'images', 'hero.png'))

      const target2 = resolveSafeProjectPath(PROJECT_ROOT, 'outputs\\campaign\\v2\\clip.mp4')
      expect(target2).toBe(path.resolve(PROJECT_ROOT, 'outputs', 'campaign', 'v2', 'clip.mp4'))

      const target3 = resolveSafeProjectPath(PROJECT_ROOT, 'references/notes.md')
      expect(target3).toBe(path.resolve(PROJECT_ROOT, 'references', 'notes.md'))

      const target4 = resolveSafeProjectPath(PROJECT_ROOT, '.muse/ledger.json')
      expect(target4).toBe(path.resolve(PROJECT_ROOT, '.muse', 'ledger.json'))
    })

    it('blocks directory traversal attacks', () => {
      const attacks = [
        '../secret.txt',
        '..\\secret.txt',
        'outputs/../../secret.txt',
        'outputs/images/../../../Windows/System32/config',
        '.',
        './outputs/file.png',
        'outputs/./file.png',
        '..'
      ]
      for (const attack of attacks) {
        expect(() => resolveSafeProjectPath(PROJECT_ROOT, attack)).toThrow(PathGuardError)
      }
    })

    it('blocks absolute paths, drive escapes, UNC paths, and null bytes', () => {
      const attacks = [
        '/etc/passwd',
        '\\Windows\\System32\\cmd.exe',
        'C:\\Windows\\System32\\cmd.exe',
        'D:/other/file.txt',
        '\\\\server\\share\\file.txt',
        'outputs/hero\0.png',
        ''
      ]
      for (const attack of attacks) {
        expect(() => resolveSafeProjectPath(PROJECT_ROOT, attack)).toThrow(PathGuardError)
      }
      expect(() => resolveSafeProjectPath('', 'outputs/a.png')).toThrow(PathGuardError)
      expect(() => resolveSafeProjectPath('C:/bad\0root', 'outputs/a.png')).toThrow(PathGuardError)
    })

    it('blocks Windows reserved device names anywhere in the path', () => {
      const reservedPaths = [
        'CON',
        'outputs/CON',
        'outputs/prn.txt',
        'outputs/NUL.json',
        'outputs/COM1/file.png',
        'outputs/lpt9.md',
        'references/aux.wav'
      ]
      for (const reserved of reservedPaths) {
        expect(() => resolveSafeProjectPath(PROJECT_ROOT, reserved)).toThrow(PathGuardError)
      }
    })

    it('blocks invalid Windows characters and trailing dots or spaces', () => {
      const invalidPaths = [
        'outputs/hero<1>.png',
        'outputs/hero:alt.png',
        'outputs/hero"quoted".png',
        'outputs/hero|pipe.png',
        'outputs/hero?.png',
        'outputs/hero*.png',
        'outputs/bad.',
        'outputs/bad ',
        'outputs/control\x07char.png'
      ]
      for (const invalid of invalidPaths) {
        expect(() => resolveSafeProjectPath(PROJECT_ROOT, invalid)).toThrow(PathGuardError)
      }
    })
  })

  describe('validateSubfolderName', () => {
    it('normalizes valid single and nested subfolder names to POSIX format', () => {
      expect(validateSubfolderName('images')).toBe('images')
      expect(validateSubfolderName('  campaign/hero  ')).toBe('campaign/hero')
      expect(validateSubfolderName('campaign\\hero\\v2')).toBe('campaign/hero/v2')
      expect(validateSubfolderName('video//scenes')).toBe('video/scenes')
    })

    it('rejects traversal, absolute, empty, and reserved subfolder names', () => {
      expect(() => validateSubfolderName('')).toThrow(PathGuardError)
      expect(() => validateSubfolderName('   ')).toThrow(PathGuardError)
      expect(() => validateSubfolderName('../outside')).toThrow(PathGuardError)
      expect(() => validateSubfolderName('campaign/../outside')).toThrow(PathGuardError)
      expect(() => validateSubfolderName('/abs')).toThrow(PathGuardError)
      expect(() => validateSubfolderName('C:\\abs')).toThrow(PathGuardError)
      expect(() => validateSubfolderName('CON')).toThrow(PathGuardError)
      expect(() => validateSubfolderName('scenes/nul')).toThrow(PathGuardError)
    })
  })

  describe('toProjectRelativePath', () => {
    it('returns POSIX-style relative path for paths inside project root', () => {
      const inside = path.join(PROJECT_ROOT, 'outputs', 'images', 'shot.png')
      expect(toProjectRelativePath(PROJECT_ROOT, inside)).toBe('outputs/images/shot.png')
    })

    it('throws PathGuardError for paths outside project root', () => {
      const outside = path.resolve('C:/Projects/OtherProject/secret.png')
      expect(() => toProjectRelativePath(PROJECT_ROOT, outside)).toThrow(PathGuardError)
    })
  })

  describe('sanitizeFileName', () => {
    it('strips invalid characters, collapses whitespace/dashes, and trims edges', () => {
      expect(sanitizeFileName('Hero Shot: v1/final *draft*')).toBe('Hero-Shot-v1-final-draft')
      expect(sanitizeFileName('  ...my   file---  ')).toBe('my-file')
    })

    it('returns fallback for empty strings or Windows reserved names', () => {
      expect(sanitizeFileName('')).toBe('asset')
      expect(sanitizeFileName('<>:"|?*')).toBe('asset')
      expect(sanitizeFileName('CON')).toBe('asset')
      expect(sanitizeFileName('nul.json', 'custom-fallback')).toBe('custom-fallback')
      expect(sanitizeFileName('COM1')).toBe('asset')
    })

    it('truncates long names to 64 characters', () => {
      const long = 'a'.repeat(100)
      expect(sanitizeFileName(long).length).toBe(64)
    })
  })
})
