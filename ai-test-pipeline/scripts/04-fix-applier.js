const fs = require('fs-extra');
const path = require('path');
const { exec } = require('child_process');
const util = require('util');
const execPromise = util.promisify(exec);

class FixApplier {
  constructor() {
    this.appliedFixes = [];
    this.failedFixes = [];
    this.backupDir = path.join(__dirname, '../backups');
  }

  async applyFixes(analysis) {
    console.log(`Applying ${analysis.fixes.length} fixes...`);
    
    // Create backup
    await this.createBackup();
    
    // Apply each fix based on risk level
    for (const fix of analysis.fixes) {
      try {
        switch(fix.riskLevel) {
          case 'low':
            await this.applyLowRiskFix(fix);
            break;
          case 'medium':
            await this.applyMediumRiskFix(fix);
            break;
          case 'high':
            await this.applyHighRiskFix(fix);
            break;
          default:
            console.warn(`Unknown risk level for fix: ${fix.riskLevel}`);
        }
      } catch (error) {
        this.failedFixes.push({
          fix,
          error: error.message,
          timestamp: new Date().toISOString()
        });
      }
    }
    
    // Run quick validation
    const validation = await this.validateAppliedFixes();
    
    return {
      total: analysis.fixes.length,
      applied: this.appliedFixes.length,
      failed: this.failedFixes.length,
      validation,
      rollbackAvailable: true
    };
  }

  async createBackup() {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(this.backupDir, `pre-fix-${timestamp}`);
    
    await fs.ensureDir(backupPath);
    
    // Copy source files
    const sourceDir = path.join(__dirname, '../../../src');
    await fs.copy(sourceDir, path.join(backupPath, 'src'));
    
    console.log(`Backup created at: ${backupPath}`);
  }

  async applyLowRiskFix(fix) {
    console.log(`Applying low-risk fix to ${fix.file}`);
    
    if (fix.patch) {
      // Apply patch format
      await this.applyPatch(fix.patch);
    } else if (fix.fixedCode) {
      // Direct code replacement
      await this.replaceFileContent(fix.file, fix.originalCode, fix.fixedCode);
    }
    
    this.appliedFixes.push({
      ...fix,
      appliedAt: new Date().toISOString(),
      method: fix.patch ? 'patch' : 'direct_replace'
    });
  }

  async applyMediumRiskFix(fix) {
    console.log(`Applying medium-risk fix to ${fix.file}`);
    
    // Create backup of specific file
    const fileBackup = path.join(this.backupDir, 'file-backups', fix.file);
    await fs.ensureDir(path.dirname(fileBackup));
    await fs.copy(fix.file, fileBackup);
    
    // Apply fix
    await this.applyLowRiskFix(fix);
    
    // Run targeted test
    await this.runTargetedTest(fix.file);
  }

  async applyHighRiskFix(fix) {
    console.log(`⚠️ High-risk fix detected for ${fix.file}`);
    console.log(`Suggestion: ${fix.fixedCode?.substring(0, 200)}...`);
    
    // Create a review file for manual inspection
    const reviewPath = path.join(__dirname, '../reviews', `${Date.now()}-${path.basename(fix.file)}.review.json`);
    await fs.ensureDir(path.dirname(reviewPath));
    
    await fs.writeJson(reviewPath, {
      fix,
      timestamp: new Date().toISOString(),
      action: 'manual_review_required',
      reason: 'High risk change'
    }, { spaces: 2 });
    
    console.log(`Review file created: ${reviewPath}`);
  }

  async applyPatch(patch) {
    // Create temporary patch file
    const patchFile = path.join(__dirname, '../temp.patch');
    await fs.writeFile(patchFile, patch);
    
    try {
      // Apply patch using git
      const { stdout, stderr } = await execPromise(`git apply ${patchFile}`);
      
      if (stderr && !stderr.includes('warning')) {
        throw new Error(`Patch failed: ${stderr}`);
      }
      
      await fs.remove(patchFile);
    } catch (error) {
      await fs.remove(patchFile);
      throw error;
    }
  }

  async replaceFileContent(filePath, original, replacement) {
    const fullPath = path.resolve(__dirname, '../../..', filePath);
    
    if (!await fs.pathExists(fullPath)) {
      throw new Error(`File not found: ${fullPath}`);
    }
    
    let content = await fs.readFile(fullPath, 'utf-8');
    
    if (!content.includes(original)) {
      throw new Error('Original code not found in file');
    }
    
    content = content.replace(original, replacement);
    await fs.writeFile(fullPath, content, 'utf-8');
  }

  async validateAppliedFixes() {
    // Run a quick sanity test
    try {
      const { stdout } = await execPromise('npm run test:quick', {
        timeout: 30000
      });
      
      return {
        passed: true,
        output: stdout.substring(0, 500) // First 500 chars
      };
    } catch (error) {
      return {
        passed: false,
        error: error.message,
        output: error.stdout?.substring(0, 500)
      };
    }
  }

  async rollbackIfNeeded(validation) {
    if (!validation.passed && this.appliedFixes.length > 0) {
      console.log('Validation failed, rolling back changes...');
      
      // Restore from backup
      const latestBackup = (await fs.readdir(this.backupDir))
        .filter(dir => dir.startsWith('pre-fix-'))
        .sort()
        .reverse()[0];
      
      if (latestBackup) {
        const backupPath = path.join(this.backupDir, latestBackup);
        const sourceDir = path.join(__dirname, '../../../src');
        
        // Clear current source
        await fs.remove(sourceDir);
        // Restore from backup
        await fs.copy(path.join(backupPath, 'src'), sourceDir);
        
        console.log('Rollback complete');
        return true;
      }
    }
    return false;
  }
}

module.exports = FixApplier;