const admin = require('firebase-admin');
const fs = require('fs-extra');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

class FirebaseUploader {
  constructor() {
    this.bucket = null;
    this.runId = uuidv4();
    this.initializeFirebase();
  }

  initializeFirebase() {
    const serviceAccount = require('../../firebase-service-account.json');
    
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
      storageBucket: process.env.FIREBASE_BUCKET
    });
    
    this.bucket = admin.storage().bucket();
  }

  async uploadFile(localPath, remotePath) {
    try {
      await this.bucket.upload(localPath, {
        destination: `test-runs/${this.runId}/${remotePath}`,
        metadata: {
          contentType: this.getContentType(localPath)
        }
      });
      
      const file = this.bucket.file(`test-runs/${this.runId}/${remotePath}`);
      const [url] = await file.getSignedUrl({
        action: 'read',
        expires: Date.now() + 7 * 24 * 60 * 60 * 1000 // 7 days
      });
      
      return url;
    } catch (error) {
      console.error(`Upload failed for ${localPath}:`, error);
      throw error;
    }
  }

  getContentType(filepath) {
    const ext = path.extname(filepath).toLowerCase();
    const types = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.json': 'application/json',
      '.txt': 'text/plain'
    };
    return types[ext] || 'application/octet-stream';
  }

  async uploadAllArtifacts() {
    const artifactsDir = path.join(__dirname, '../artifacts');
    const uploads = [];
    
    // Upload screenshots
    const screenshotsDir = path.join(artifactsDir, 'screenshots');
    if (await fs.pathExists(screenshotsDir)) {
      const screenshots = await fs.readdir(screenshotsDir);
      
      for (const screenshot of screenshots) {
        const localPath = path.join(screenshotsDir, screenshot);
        const url = await this.uploadFile(localPath, `screenshots/${screenshot}`);
        uploads.push({
          type: 'screenshot',
          name: screenshot,
          url
        });
      }
    }
    
    // Upload logs
    const logsDir = path.join(artifactsDir, 'logs');
    if (await fs.pathExists(logsDir)) {
      const logs = await fs.readdir(logsDir);
      
      for (const log of logs) {
        const localPath = path.join(logsDir, log);
        const url = await this.uploadFile(localPath, `logs/${log}`);
        uploads.push({
          type: 'log',
          name: log,
          url
        });
      }
    }
    
    // Save manifest
    const manifest = {
      runId: this.runId,
      timestamp: new Date().toISOString(),
      uploads,
      totalArtifacts: uploads.length
    };
    
    const manifestPath = path.join(artifactsDir, 'manifest.json');
    await fs.writeJson(manifestPath, manifest, { spaces: 2 });
    
    // Upload manifest itself
    const manifestUrl = await this.uploadFile(manifestPath, 'manifest.json');
    
    return {
      runId: this.runId,
      manifestUrl,
      artifacts: uploads,
      storagePath: `test-runs/${this.runId}/`
    };
  }
}

module.exports = FirebaseUploader;