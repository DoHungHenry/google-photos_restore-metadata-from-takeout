#!/usr/bin/env node

/**
 * Count file types in a directory and its subdirectories
 * Usage: node count_files.js [directory]
 */

const fs = require('fs');
const path = require('path');

const fileTypes = {};
let totalFiles = 0;
let processedDirs = 0;

function walkDir(dir) {
  try {
    const files = fs.readdirSync(dir);
    processedDirs++;

    files.forEach((file) => {
      try {
        const fullPath = path.join(dir, file);
        const stat = fs.statSync(fullPath);

        if (stat.isDirectory()) {
          walkDir(fullPath);
        } else {
          const ext = path.extname(file).toLowerCase() || 'no-extension';
          
          // Skip metadata files
          if (!file.includes('supplemental-metadata') && !file.endsWith('.json')) {
            fileTypes[ext] = (fileTypes[ext] || 0) + 1;
            totalFiles++;
          }
        }
      } catch (err) {
        // Skip files we can't access
      }
    });
  } catch (err) {
    console.error(`Error reading directory ${dir}: ${err.message}`);
  }
}

function formatBytes(bytes) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
}

function calculateDirSize(dir) {
  let size = 0;
  try {
    const files = fs.readdirSync(dir);
    files.forEach((file) => {
      try {
        const fullPath = path.join(dir, file);
        const stat = fs.statSync(fullPath);
        if (stat.isDirectory()) {
          size += calculateDirSize(fullPath);
        } else {
          size += stat.size;
        }
      } catch (err) {
        // Skip
      }
    });
  } catch (err) {
    // Skip
  }
  return size;
}

// Main
const args = process.argv.slice(2);
const targetDir = args[0] || '.';

if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
  console.log(`Error: Directory not found: ${targetDir}`);
  process.exit(1);
}

console.log(`\n📊 Scanning files in: ${targetDir}\n`);
console.log('Counting files... (this may take a while for 320GB)\n');

const startTime = Date.now();

// Get total directory size
console.log('Calculating total size...');
const totalSize = calculateDirSize(targetDir);

// Walk through all files
walkDir(targetDir);

const endTime = Date.now();
const duration = ((endTime - startTime) / 1000).toFixed(2);

// Sort by count
const sorted = Object.entries(fileTypes)
  .sort(([, a], [, b]) => b - a);

console.log(`\n${'='.repeat(50)}`);
console.log(`Results (scanned ${processedDirs} directories in ${duration}s)`);
console.log(`${'='.repeat(50)}\n`);

console.log(`Total files: ${totalFiles}`);
console.log(`Total size: ${formatBytes(totalSize)}\n`);

console.log('File types breakdown:\n');
console.log(`${'Extension'.padEnd(15)} ${'Count'.padEnd(12)} Percentage`);
console.log('-'.repeat(50));

sorted.forEach(([ext, count]) => {
  const percentage = ((count / totalFiles) * 100).toFixed(2);
  console.log(`${ext.padEnd(15)} ${count.toString().padEnd(12)} ${percentage}%`);
});

console.log(`\n${'='.repeat(50)}\n`);