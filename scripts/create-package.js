#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// Read package.json to get version
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const version = packageJson.version;

// Create build directory if it doesn't exist
if (!fs.existsSync('build')) {
    fs.mkdirSync('build');
    console.log('📁 Created build directory');
}

// Define the ZIP filename
const zipName = `jira-compass-chrome-extension-v${version}.zip`;
const zipPath = path.join('build', zipName);

// Remove existing ZIP if it exists
if (fs.existsSync(zipPath)) {
    fs.unlinkSync(zipPath);
    console.log('🗑️  Removed existing package');
}

console.log('📦 Creating Chrome Web Store package...');

try {
    // Create ZIP package from dist folder
    const command = `cd dist && zip -r "../${zipPath}" . -x "*.DS_Store" "*.git*" "*node_modules*"`;
    execSync(command, { stdio: 'inherit' });
    
    // Get file size
    const stats = fs.statSync(zipPath);
    const fileSizeInMB = (stats.size / (1024 * 1024)).toFixed(2);
    
    console.log('');
    console.log('✅ Chrome Web Store package created successfully!');
    console.log(`📁 Location: ${zipPath}`);
    console.log(`📊 Size: ${fileSizeInMB} MB`);
    console.log('');
    console.log('🚀 Ready for Chrome Web Store submission!');
    console.log('');
    console.log('Next steps:');
    console.log('1. Go to https://chrome.google.com/webstore/devconsole');
    console.log('2. Click "Add new item"');
    console.log(`3. Upload ${zipName}`);
    console.log('4. Fill in store listing details');
    console.log('5. Submit for review');
    
} catch (error) {
    console.error('❌ Error creating package:', error.message);
    process.exit(1);
} 