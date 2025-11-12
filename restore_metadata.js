#!/usr/bin/env node

/**
 * Restore metadata from Google Takeout JSON files to photos/videos
 * Works with HEIC, JPG, PNG, MP4, MOV, etc.
 * 
 * Usage: node restore_metadata.js [source_dir] [output_dir] [--batch-size N]
 * Default: node restore_metadata.js (uses ./GooglePhotos and ./Photos)
 * --batch-size: Number of files to process per exiftool call (default: 50)
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const os = require('os');

// Log files in ARCHIVE root
const successLogPath = path.join(__dirname, 'success.txt');
const failedLogPath = path.join(__dirname, 'failed.txt');

// Default batch size for exiftool processing
let BATCH_SIZE = 50;

// Check if exiftool is installed
function hasExiftool() {
  try {
    execSync('which exiftool', { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

// Write to log file
function writeLog(filePath, message) {
  try {
    fs.appendFileSync(filePath, message + '\n', 'utf-8');
  } catch (err) {
    console.log(`⚠ Could not write to log: ${err.message}`);
  }
}

// Parse timestamp from Google Takeout JSON
function parseTimestamp(timestamp) {
  try {
    return new Date(parseInt(timestamp) * 1000);
  } catch {
    return null;
  }
}

// Format date for exiftool
function formatDate(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  const seconds = String(date.getUTCSeconds()).padStart(2, '0');
  return `${year}:${month}:${day} ${hours}:${minutes}:${seconds}`;
}

// Update file modification time
function updateFileTime(filePath, metadata) {
  try {
    let timestamp = null;

    if (metadata.photoTakenTime) {
      timestamp = parseTimestamp(metadata.photoTakenTime.timestamp);
    } else if (metadata.creationTime) {
      timestamp = parseTimestamp(metadata.creationTime.timestamp);
    }

    if (timestamp) {
      const time = timestamp.getTime() / 1000;
      fs.utimesSync(filePath, time, time);
      return true;
    }
  } catch (err) {
    throw new Error(`Could not update file time: ${err.message}`);
  }
  return false;
}

// Move file to bin (trash)
function moveToTrash(filePath) {
  try {
    const binDir = path.join(path.dirname(filePath), '.bin');
    if (!fs.existsSync(binDir)) {
      fs.mkdirSync(binDir, { recursive: true });
    }
    
    const fileName = path.basename(filePath);
    let trashPath = path.join(binDir, fileName);
    
    // Handle duplicates in bin
    let counter = 1;
    while (fs.existsSync(trashPath)) {
      const ext = path.extname(fileName);
      const name = path.basename(fileName, ext);
      trashPath = path.join(binDir, `${name}_${counter}${ext}`);
      counter++;
    }
    
    fs.renameSync(filePath, trashPath);
    return true;
  } catch (err) {
    throw new Error(`Could not move to bin: ${err.message}`);
  }
}

// Build exiftool arguments for a single file
function buildExiftoolArgs(filePath, metadata) {
  const args = [];

  // Date taken
  if (metadata.photoTakenTime) {
    const dt = parseTimestamp(metadata.photoTakenTime.timestamp);
    if (dt) {
      const dateStr = formatDate(dt);
      args.push(`-DateTimeOriginal=${dateStr}`);
      args.push(`-CreateDate=${dateStr}`);
      args.push(`-ModifyDate=${dateStr}`);
    }
  }

  // GPS location
  if (metadata.geoData) {
    const geo = metadata.geoData;
    if (geo.latitude !== undefined && geo.longitude !== undefined) {
      const lat = parseFloat(geo.latitude);
      const lon = parseFloat(geo.longitude);
      args.push(`-GPSLatitude=${lat}`);
      args.push(`-GPSLongitude=${lon}`);
      args.push(`-GPSLatitudeRef=${lat >= 0 ? 'N' : 'S'}`);
      args.push(`-GPSLongitudeRef=${lon >= 0 ? 'E' : 'W'}`);

      if (geo.altitude !== undefined) {
        const alt = parseFloat(geo.altitude);
        args.push(`-GPSAltitude=${alt}`);
        args.push(`-GPSAltitudeRef=${alt >= 0 ? 0 : 1}`);
      }
    }
  }

  // Description
  if (metadata.description && metadata.description.trim()) {
    const desc = metadata.description.replace(/"/g, '\\"');
    args.push(`-Description=${desc}`);
  }

  return args;
}

// Batch process files with exiftool (MUCH faster!)
function batchProcessWithExiftool(batch) {
  const tmpDir = path.join(os.tmpdir(), `exiftool_batch_${Date.now()}`);
  
  try {
    fs.mkdirSync(tmpDir, { recursive: true });
    
    // Create argument file for exiftool
    const argFile = path.join(tmpDir, 'args.txt');
    const argLines = ['-overwrite_original'];
    
    // Build per-file arguments
    for (const { filePath, metadata } of batch) {
      const args = buildExiftoolArgs(filePath, metadata);
      argLines.push(...args);
      argLines.push(filePath);
    }
    
    fs.writeFileSync(argFile, argLines.join('\n'), 'utf-8');
    
    // Execute exiftool once for entire batch
    execSync(`exiftool -@ "${argFile}"`, { 
      stdio: 'pipe',
      maxBuffer: 10 * 1024 * 1024 // 10MB buffer for large batches
    });
    
    // Clean up
    fs.unlinkSync(argFile);
    fs.rmdirSync(tmpDir);
    
    return true;
  } catch (err) {
    // Clean up on error
    try {
      if (fs.existsSync(tmpDir)) {
        const files = fs.readdirSync(tmpDir);
        files.forEach(f => fs.unlinkSync(path.join(tmpDir, f)));
        fs.rmdirSync(tmpDir);
      }
    } catch {}
    
    throw new Error(`Batch exiftool error: ${err.message}`);
  }
}

// Process batch of files
function processBatch(batch, outputDir) {
  const results = {
    processed: [],
    failed: []
  };

  // Step 1: Try to update metadata for entire batch with exiftool
  let metadataSuccess = false;
  if (hasExiftool()) {
    try {
      batchProcessWithExiftool(batch);
      metadataSuccess = true;
    } catch (err) {
      console.log(`⚠ Batch metadata update failed: ${err.message}`);
      console.log(`  Falling back to individual processing...`);
    }
  }

  // Step 2: Process each file individually
  for (const { filePath, jsonPath, metadata } of batch) {
    const fileName = path.basename(filePath);
    const successMessages = [];
    const errorMessages = [];
    
    try {
      // If batch metadata failed, try individual file
      if (!metadataSuccess && hasExiftool()) {
        try {
          batchProcessWithExiftool([{ filePath, metadata }]);
          successMessages.push('metadata updated');
        } catch (err) {
          errorMessages.push(`metadata update failed: ${err.message}`);
          throw new Error(`Metadata update failed: ${err.message}`);
        }
      } else if (metadataSuccess) {
        successMessages.push('metadata updated');
      }

      // Update file timestamps
      try {
        updateFileTime(filePath, metadata);
        successMessages.push('file time updated');
      } catch (err) {
        errorMessages.push(`file time update failed: ${err.message}`);
      }

      // Move file to output directory
      const ext = path.extname(fileName);
      const outputPath = path.join(outputDir, fileName);
      let finalPath = outputPath;
      let counter = 1;
      while (fs.existsSync(finalPath)) {
        const name = path.basename(fileName, ext);
        finalPath = path.join(outputDir, `${name}_${counter}${ext}`);
        counter++;
      }

      fs.renameSync(filePath, finalPath);
      successMessages.push('moved to Photos');
      
      // Move JSON to bin
      try {
        moveToTrash(jsonPath);
        successMessages.push('JSON moved to bin');
      } catch (err) {
        errorMessages.push(`JSON trash failed: ${err.message}`);
      }
      
      // Log success with all messages
      writeLog(successLogPath, `${fileName}/${filePath}: ${successMessages.join(', ')}`);
      
      results.processed.push(fileName);
      console.log(`✓ ${fileName}`);
      
    } catch (err) {
      // Log failure with all error messages
      writeLog(failedLogPath, `${fileName}/${filePath}: ${errorMessages.join(', ')}`);
      results.failed.push(fileName);
      console.log(`✗ ${fileName} - ${err.message}`);
    }
  }

  return results;
}

// Validate that JSON metadata matches the media file
function validateJsonMetadata(mediaFileName, metadata) {
  // Check if title field exists and matches the media filename
  if (metadata.title) {
    const titleLower = metadata.title.toLowerCase();
    const fileNameLower = mediaFileName.toLowerCase();
    
    // Exact match (case-insensitive)
    if (titleLower === fileNameLower) {
      return true;
    }
    
    // Sometimes title might have different extension or be truncated
    // Check if the base names match (without extensions)
    const titleBase = path.basename(metadata.title, path.extname(metadata.title)).toLowerCase();
    const fileBase = path.basename(mediaFileName, path.extname(mediaFileName)).toLowerCase();
    
    if (titleBase === fileBase) {
      return true;
    }
  }
  
  // If no title field, we can't validate but shouldn't reject
  // (older exports might not have title field)
  if (!metadata.title) {
    return true;
  }
  
  return false;
}

// Find JSON file for a media file with all possible naming patterns
function findJsonFile(mediaFilePath, dirFiles) {
  const dir = path.dirname(mediaFilePath);
  const fileName = path.basename(mediaFilePath);
  const fileNameLower = fileName.toLowerCase();
  
  // All possible JSON suffixes Google Photos uses
  const jsonSuffixes = [
    '.json',                      // Standard: filename.ext.json
    '.supplemental-metadata.json', // Full name
    '.supplemental-met.json',     // Truncated variations
    '.supplemen.json',
    '.suppleme.json',
    '.supplem.json',
    '.supple.json',
    '.suppl.json',
    '.supp.json',
    '.supplement.json'            // Alternative spelling
  ];
  
  // Try each suffix pattern
  for (const suffix of jsonSuffixes) {
    const jsonFileName = fileName + suffix;
    const jsonPath = path.join(dir, jsonFileName);
    
    if (fs.existsSync(jsonPath)) {
      try {
        // Read and validate the JSON content
        const metadata = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
        
        // Validate that the title matches the media filename
        if (validateJsonMetadata(fileName, metadata)) {
          return { jsonPath, metadata };
        } else {
          console.log(`⚠ JSON title mismatch for ${fileName}: expected "${fileName}", got "${metadata.title}"`);
        }
      } catch (err) {
        // Invalid JSON, continue searching
        continue;
      }
    }
  }
  
  // Fallback: Search for any JSON file that starts with the media filename
  // This handles edge cases and unknown patterns
  const matchingJsonFiles = dirFiles.filter(f => {
    const fLower = f.toLowerCase();
    return fLower.startsWith(fileNameLower) && fLower.endsWith('.json');
  });
  
  // Try each matching JSON file and validate
  for (const jsonFile of matchingJsonFiles) {
    const jsonPath = path.join(dir, jsonFile);
    try {
      const metadata = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
      
      if (validateJsonMetadata(fileName, metadata)) {
        return { jsonPath, metadata };
      }
    } catch (err) {
      // Invalid JSON, continue searching
      continue;
    }
  }
  
  return null;
}

// Cache directory listings to improve performance
const dirCache = new Map();

function getCachedDirFiles(dir) {
  if (!dirCache.has(dir)) {
    try {
      dirCache.set(dir, fs.readdirSync(dir));
    } catch (err) {
      dirCache.set(dir, []);
    }
  }
  return dirCache.get(dir);
}

// Scan directory and collect all files with JSON
function scanDirectory(directory) {
  const supportedExtensions = ['.heic', '.heif', '.jpg', '.jpeg', '.png', '.tiff', '.tif', '.mp4', '.mov', '.m4v', '.avi', '.mkv', '.gif', '.webp'];
  const fileList = [];

  console.log(`\nScanning directory: ${directory}\n`);

  function walkDir(dir) {
    try {
      const files = fs.readdirSync(dir);

      for (const file of files) {
        const fullPath = path.join(dir, file);
        
        // Skip bin directories
        if (path.basename(dir) === '.bin' || file === '.bin') {
          continue;
        }
        
        try {
          const stat = fs.statSync(fullPath);

          if (stat.isDirectory()) {
            walkDir(fullPath);
          } else {
            const ext = path.extname(file).toLowerCase();
            if (supportedExtensions.includes(ext)) {
              // Get cached directory listing
              const dir = path.dirname(fullPath);
              const dirFiles = getCachedDirFiles(dir);
              
              // Find JSON file using improved search with validation
              const jsonResult = findJsonFile(fullPath, dirFiles);

              if (jsonResult) {
                const { jsonPath, metadata } = jsonResult;
                fileList.push({ filePath: fullPath, jsonPath, metadata });
              } else {
                console.log(`✗ ${file} (no matching metadata file found)`);
                writeLog(failedLogPath, `failed processing ${file}: no matching metadata file found`);
              }
            }
          }
        } catch (err) {
          console.log(`⚠ Error accessing ${file}: ${err.message}`);
        }
      }
    } catch (err) {
      console.log(`⚠ Error reading directory ${dir}: ${err.message}`);
    }
  }

  walkDir(directory);
  
  // Clear cache after scanning
  dirCache.clear();
  
  return fileList;
}

// Main processing function
function processDirectory(directory, outputDir) {
  console.log(`Scanning for files...`);
  
  // Create output directory if it doesn't exist
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // Scan all files first
  const fileList = scanDirectory(directory);
  
  console.log(`\nFound ${fileList.length} files with metadata\n`);
  console.log(`Processing in batches of ${BATCH_SIZE}...\n`);

  let totalProcessed = 0;
  let totalFailed = 0;

  // Process files in batches
  for (let i = 0; i < fileList.length; i += BATCH_SIZE) {
    const batch = fileList.slice(i, i + BATCH_SIZE);
    const batchNum = Math.floor(i / BATCH_SIZE) + 1;
    const totalBatches = Math.ceil(fileList.length / BATCH_SIZE);
    
    console.log(`\n--- Batch ${batchNum}/${totalBatches} (${batch.length} files) ---`);
    
    const result = processBatch(batch, outputDir);
    totalProcessed += result.processed.length;
    totalFailed += result.failed.length;
  }

  console.log(`\n${'='.repeat(50)}`);
  console.log(`Processed: ${totalProcessed}`);
  console.log(`Failed: ${totalFailed}`);
  console.log(`${'='.repeat(50)}\n`);
}

// Main
const args = process.argv.slice(2);

let sourceSet = false;
let outputSet = false;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--batch-size' && i + 1 < args.length) {
    BATCH_SIZE = parseInt(args[i + 1]);
    if (isNaN(BATCH_SIZE) || BATCH_SIZE < 1) {
      console.log('Error: Invalid batch size. Using default: 50');
      BATCH_SIZE = 50;
    }
    i++;
  } else if (!args[i].startsWith('--')) {
    if (!sourceSet) {
      sourceDir = args[i];
      sourceSet = true;
    } else if (!outputSet) {
      outputDir = args[i];
      outputSet = true;
    }
  }
}

if (!fs.existsSync(sourceDir)) {
  console.log('Error: Source directory not found: ' + sourceDir);
  console.log('\nUsage: node restore_metadata.js [source_dir] [output_dir] [--batch-size N]');
  console.log('Default: node restore_metadata.js (uses ./GooglePhotos and ./Photos)');
  console.log('Example: node restore_metadata.js ./GooglePhotos ./Photos --batch-size 100');
  process.exit(1);
}

console.log('\n📸 Google Takeout Metadata Restorer (Batch Processing)\n');

if (!hasExiftool()) {
  console.log('⚠  exiftool not found. Install it for full metadata support:');
  console.log('   macOS: brew install exiftool');
  console.log('   Linux: sudo apt-get install libimage-exiftool-perl\n');
}

console.log(`Source: ${sourceDir}`);
console.log(`Output: ${outputDir}`);
console.log(`Batch size: ${BATCH_SIZE}`);
console.log(`Success log: ${successLogPath}`);
console.log(`Failed log: ${failedLogPath}\n`);

const startTime = Date.now();
processDirectory(sourceDir, outputDir);
const endTime = Date.now();

console.log(`\nTotal time: ${((endTime - startTime) / 1000).toFixed(2)}s`);