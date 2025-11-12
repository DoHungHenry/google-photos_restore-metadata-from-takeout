# google-photos_restore-metadata-from-takeout

Restore metadata (date, location, description) from Google Takeout JSON files to your photos and videos.

## Setup Steps

>> Step 1: Create a root_folder
>>
>> Step 2: move GooglePhotos which extracting from google takeout zip to inside this root_folder
>>
>> Step 3: Copy restore_metadata.js to root_folder
>>
>> Step 4: Add a target folder called target_photos to root_folder

## Example folder structure

Before processing:

```
root_folder/
├── restore_metadata.js
├── GooglePhotos/                    (extracted from Google Takeout)
│   ├── Album 1/
│   │   ├── IMG_1234.jpg
│   │   ├── IMG_1234.jpg.json
│   │   ├── IMG_5678.heic
│   │   └── IMG_5678.heic.json
│   ├── Album 2/
│   │   ├── VID_2023.mp4
│   │   ├── VID_2023.mp4.json
│   │   ├── photo.png
│   │   └── photo.png.json
│   └── 2023-01-15/
│       ├── PXL_20230115_123456.jpg
│       ├── PXL_20230115_123456.jpg.json
│       ├── video.mov
│       └── video.mov.json
└── target_photos/                   (output folder)
```

After processing:

```
root_folder/
├── restore_metadata.js
├── success.txt                      (log of successfully processed files)
├── failed.txt                       (log of failed files)
├── GooglePhotos/
│   ├── Album 1/
│   │   └── .bin/                    (JSON files moved here)
│   │       ├── IMG_1234.jpg.json
│   │       └── IMG_5678.heic.json
│   ├── Album 2/
│   │   └── .bin/
│   │       ├── VID_2023.mp4.json
│   │       └── photo.png.json
│   └── 2023-01-15/
│       └── .bin/
│           ├── PXL_20230115_123456.jpg.json
│           └── video.mov.json
└── target_photos/                   (processed files with restored metadata)
    ├── IMG_1234.jpg
    ├── IMG_5678.heic
    ├── VID_2023.mp4
    ├── photo.png
    ├── PXL_20230115_123456.jpg
    └── video.mov
```

## Usage

From inside `root_folder`, run:

```bash
node restore_metadata.js GooglePhotos target_photos
```

Or with custom batch size:

```bash
node restore_metadata.js GooglePhotos target_photos --batch-size 100
```

## What it does

1. Scans `GooglePhotos/` recursively for media files and their matching `.json` metadata
2. Updates EXIF metadata (date taken, GPS location, description) using exiftool
3. Updates file modification times
4. Moves processed media files to `target_photos/`
5. Moves JSON metadata files to `.bin/` folders (for cleanup)
6. Creates logs: `success.txt` and `failed.txt`

## Requirements

- Node.js
- exiftool (recommended for full metadata support)
  - macOS: `brew install exiftool`
  - Linux: `sudo apt-get install libimage-exiftool-perl`

## Supported formats

HEIC, HEIF, JPG, JPEG, PNG, TIFF, MP4, MOV, M4V, AVI, MKV, GIF, WEBP
