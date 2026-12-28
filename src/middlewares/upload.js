import multer from 'multer';
import { RESUME_MAX_BYTES } from '../constants.js';
import { AppError } from '../utils/AppError.js';

const parse = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: RESUME_MAX_BYTES, files: 1, fields: 1, fieldSize: 1024, parts: 2 },
}).single('file');

/** Reads a form with one `file` into req.file.buffer. */
export function readUpload(req, res, next) {
  parse(req, res, (err) => {
    if (err?.code === 'LIMIT_FILE_SIZE') {
      return next(new AppError('PAYLOAD_TOO_LARGE', 'The file is larger than 5 MB.'));
    }
    if (err) return next(new AppError('VALIDATION_ERROR', 'The form could not be read.', { cause: err }));
    if (!req.file) return next(new AppError('VALIDATION_ERROR', 'file: a PDF is required'));
    next();
  });
}
