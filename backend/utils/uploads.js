/*
 * Upload configuration and cleanup helpers.
 *
 * Owns the backend upload directory, Multer storage, file size limits, accepted
 * image MIME types, generated filenames, and failed-upload cleanup. Delivery
 * routes import the configured upload middleware for photo completion requests.
 */
const fs = require('fs');
const multer = require('multer');
const path = require('path');

const uploadDir = path.join(__dirname, '..', 'uploads');

if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, {
        recursive: true
    });
}

const allowedMimeTypes = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif'
]);

const extensionByMimeType = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/heic': '.heic',
    'image/heif': '.heif'
};

const storage = multer.diskStorage({
    destination: (req, file, callback) => {
        callback(null, uploadDir);
    },

    filename: (req, file, callback) => {
        const extension =
            extensionByMimeType[file.mimetype] ||
            path.extname(file.originalname).toLowerCase();

        const uniqueFilename =
            `${Date.now()}-${Math.round(Math.random() * 1e9)}${extension}`;

        callback(null, uniqueFilename);
    }
});

const upload = multer({
    storage,

    limits: {
        fileSize: 20 * 1024 * 1024,
        files: 1
    },

    fileFilter: (req, file, callback) => {
        if (!allowedMimeTypes.has(file.mimetype)) {
            return callback(
                new Error(
                    'Kun JPG, PNG, WebP, HEIC og HEIF billeder er tilladt'
                )
            );
        }

        callback(null, true);
    }
});

function removeUploadedFile(file) {
    if (!file || !file.path) {
        return;
    }

    fs.unlink(file.path, (err) => {
        if (err && err.code !== 'ENOENT') {
            console.error(
                'Kunne ikke slette uploadet fil:',
                err.message
            );
        }
    });
}

module.exports = {
    removeUploadedFile,
    upload,
    uploadDir
};
