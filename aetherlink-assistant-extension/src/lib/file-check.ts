// The server locks an account after 5 refused files in 10 minutes. So a file that it would refuse
// (ALLOWED_MIME_TYPES in backend/app/api/v1/documents.py) is stopped here and never sent.

/** For the file window of the browser. */
export const ACCEPTED_FILES = '.pdf,.docx,.pptx,.txt,.png,.jpg,.jpeg'

const ACCEPTED = new Set(ACCEPTED_FILES.split(','))
const REFUSED_INSIDE_NAME = /\.(exe|js|xml|bat|cmd|vbs|ps1|scr|jar|tar|gz|tgz|zip|7z|rar|bz2|xz)\./i

export class UnsupportedFileError extends Error {}

export function checkFileName(name: string): void {
  const extension = name.match(/\.[^.\s]+$/)?.[0].toLowerCase() ?? ''
  if (!ACCEPTED.has(extension)) {
    throw new UnsupportedFileError(
      `${extension ? extension.slice(1).toUpperCase() : 'These'} files are not supported. Use PDF, DOCX, PPTX, TXT, PNG or JPG.`,
    )
  }
  if (REFUSED_INSIDE_NAME.test(name)) {
    throw new UnsupportedFileError('This file name has two file types in it. Rename the file and try again.')
  }
}

const startsWith = (bytes: Uint8Array, start: number[]) => start.every((byte, i) => bytes[i] === byte)

function isText(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false
  try {
    new TextDecoder('utf-8', {fatal: true}).decode(bytes, {stream: true})
    return true
  } catch {
    return false
  }
}

/** Checks the name and also that the file really is what its name says. */
export async function checkFile(file: Blob, name: string): Promise<void> {
  checkFileName(name)
  if (file.size === 0) throw new UnsupportedFileError('This file is empty.')

  const bytes = new Uint8Array(await file.slice(0, 2048).arrayBuffer())
  const extension = name.split('.').pop()!.toLowerCase()
  const isReal =
    extension === 'pdf'
      ? startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])
      : extension === 'docx' || extension === 'pptx'
        ? startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])
        : extension === 'png'
          ? startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])
          : extension === 'txt'
            ? isText(bytes)
            : startsWith(bytes, [0xff, 0xd8, 0xff])
  if (!isReal) throw new UnsupportedFileError(`This is not a real ${extension.toUpperCase()} file, so it was not sent.`)
}
