#!/usr/bin/env node
// Test suite for follow-instructions-stdin.mjs
import { followInstructions } from './follow-instructions-stdin.mjs';
import fs from 'node:fs';

console.log('Running tests for follow-instructions-stdin.mjs...\n');

// Test 1: Basic file creation instruction
console.log('Test 1: Basic file creation instruction');
await followInstructions("Create a file test1.txt with content 'Test content 1'");
checkFileExists('test1.txt', 'Test content 1');

// Test 2: Write instruction
console.log('\nTest 2: Write instruction');
await followInstructions("Write 'Test content 2' to 'test2.txt'");
checkFileExists('test2.txt', 'Test content 2');

// Test 3: Echo instruction
console.log('\nTest 3: Echo instruction');
await followInstructions("echo 'Test content 3' > test3.txt");
checkFileExists('test3.txt', 'Test content 3');

// Test 4: General instructions (should save to instructions.txt)
console.log('\nTest 4: General instructions');
await followInstructions("This is a general instruction that should be saved to instructions.txt");
checkFileExists('instructions.txt', 'This is a general instruction that should be saved to instructions.txt');

// Test 5: Empty instructions
console.log('\nTest 5: Empty instructions');
try {
  await followInstructions("");
  console.log('Empty instructions handled appropriately');
} catch (error) {
  console.log('Error handling empty instructions:', error.message);
}

console.log('\nTests completed. Cleaning up...');

// Cleanup
cleanupTestFiles();

function checkFileExists(filename, expectedContent) {
  try {
    const content = fs.readFileSync(filename, 'utf8');
    if (content === expectedContent) {
      console.log(`✓ File ${filename} created successfully with correct content`);
    } else {
      console.log(`✗ File ${filename} has incorrect content. Expected: "${expectedContent}", Got: "${content}"`);
    }
  } catch (error) {
    console.log(`✗ Failed to read file ${filename}:`, error.message);
  }
}

function cleanupTestFiles() {
  const testFiles = ['test1.txt', 'test2.txt', 'test3.txt', 'instructions.txt'];
  testFiles.forEach(file => {
    try {
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);
        console.log(`Cleaned up ${file}`);
      }
    } catch (error) {
      console.log(`Failed to clean up ${file}:`, error.message);
    }
  });
}