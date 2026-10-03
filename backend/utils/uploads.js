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

// Deletes a rejected, duplicate, or otherwise unused Multer upload from disk.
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

// Verifies the file header matches one of the accepted image formats.
async function validateUploadedImage(file) {
    if (!file || !file.path) {
        throw new Error('Billedfil mangler');
    }

    const fileHandle = await fs.promises.open(file.path, 'r');
    const header = Buffer.alloc(32);

    try {
        await fileHandle.read(header, 0, header.length, 0);
    } finally {
        await fileHandle.close();
    }
    const isJpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    const isPng = header.subarray(0, 8).equals(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    );
    const isWebp = header.toString('ascii', 0, 4) === 'RIFF' &&
        header.toString('ascii', 8, 12) === 'WEBP';
    const heifBrand = header.toString('ascii', 8, 12);
    const isHeif = header.toString('ascii', 4, 8) === 'ftyp' &&
        ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(heifBrand);

    if (!isJpeg && !isPng && !isWebp && !isHeif) {
        throw new Error('Filens indhold er ikke et gyldigt billede');
    }

    return true;
}

module.exports = {
    removeUploadedFile,
    upload,
    uploadDir,
    validateUploadedImage
};
