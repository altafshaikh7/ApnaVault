import { Router, type NextFunction, type Request, type Response } from 'express';
import { endpoint } from '../controllers/endpoint.js';
import { duplicateGroups, findMatch } from '../services/duplicates.js';
import { fingerprint } from '../services/fingerprint.js';
import multer from 'multer';
import { DocumentController } from '../controllers/documentController.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { AppError } from '../utils/AppError.js';
import { MAX_FILE_SIZE, validateFile } from '../utils/fileValidator.js';

export const documentsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: 1, fields: 12, fieldSize: 16 * 1024 },
});

export function receiveDocument(req: Request, res: Response, next: NextFunction): void {
  upload.single('file')(req, res, (error: unknown) => {
    if (error) {
      if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
        return next(new AppError('File exceeds the 10 MiB limit', 413));
      }
      return next(new AppError('Invalid document upload', 400));
    }

    try {
      if (!req.file) throw new AppError('A document file is required', 400);
      validateFile(req.file);
      next();
    } catch (validationError) {
      next(validationError);
    }
  });
}

documentsRouter.use(requireAuth);

// Document collection routes
documentsRouter.post('/', receiveDocument, DocumentController.upload);
documentsRouter.get('/', DocumentController.list);
documentsRouter.get('/stats', DocumentController.stats);

documentsRouter.get(
  '/duplicates',
  endpoint((user, req) => duplicateGroups(user, req.query)),
);
documentsRouter.post(
  '/check',
  receiveDocument,
  endpoint(async (user, req) => {
    const signature = await fingerprint(req.file!.buffer, req.file!.mimetype);
    return (
      (await findMatch(user, signature)) ?? {
        kind: 'Unique document',
        visual: !!signature.visual.length,
      }
    );
  }),
);

// Single document routes
documentsRouter.get('/:id/download', DocumentController.download);
documentsRouter.get('/:id/preview', DocumentController.preview);
documentsRouter.patch('/:id/move', DocumentController.move);
documentsRouter.get('/:id', DocumentController.get);
documentsRouter.delete('/:id', DocumentController.delete);
