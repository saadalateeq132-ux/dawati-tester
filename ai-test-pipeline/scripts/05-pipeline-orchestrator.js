const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const TestRunner = require('./01-test-runner');
const FirebaseUploader = require('./02-upload-artifacts');
const AIAnalyzer = require('./03-ai-analyzer');
const FixApplier = require('./04-fix-applier');
const fs = require('fs-extra');

class PipelineOrchestrator {
  constructor() {
    this.currentFlowIndex = 0;
    this.maxRetries = parseInt(process.env.MAX_RETRIES) || 3;
    this.confidenceThreshold = parseInt(process.env.CONFIDENCE_THRESHOLD) || 95;
    this.autoAdvance = process.env.AUTO_ADVANCE === 'true';
    this.results = {
      flows: [],
      startTime: new Date().toISOString()
    };
  }

  async run() {
    console.log('🚀 Starting AI-Powered Self-Healing Test Pipeline');
    
    const flows = require('../config/test-flows.json').flows;
    
    for (let i = 0; i < flows.length; i++) {
      const flow = flows[i];
      console.log(`\n📋 Processing Flow: ${flow.name} (${i + 1}/${flows.length})`);
      
      let flowSuccess = false;
      let attempt = 1;
      
      while (!flowSuccess && attempt <= this.maxRetries) {
        console.log(`\n🔄 Attempt ${attempt}/${this.maxRetries}`);
        
        const result = await this.executeFlowWithHealing(flow, attempt);
        
        if (result.status === 'success' || result.status === 'success_after_fix') {
          console.log(`✅ Flow "${flow.name}" completed successfully`);
          flowSuccess = true;
          this.results.flows.push(result);
          
          if (this.autoAdvance) {
            console.log('➡️ Auto-advancing to next flow...');
          }
        } else {
          console.log(`❌ Attempt ${attempt} failed, retrying...`);
          attempt++;
          
          if (attempt > this.maxRetries) {
            console.log(`🚨 Flow "${flow.name}" failed after ${this.maxRetries} attempts`);
            this.results.flows.push(result);
            
            if (!this.autoAdvance) {
              console.log('⏸️ Auto-advance disabled, stopping pipeline');
              break;
            }
          }
        }
      }
    }
    
    await this.generateFinalReport();
    console.log('\n🎉 Pipeline completed!');
  }

  async executeFlowWithHealing(flow, attempt) {
    const flowResult = {
      flow: flow.name,
      attempt,
      startTime: new Date().toISOString(),
      steps: []
    };
    
    try {
      // Step 1: Run Tests
      console.log('  1. Running tests...');
      const testRunner = new TestRunner();
      await testRunner.initialize();
      await testRunner.executeTestFlow(flow);
      const testResults = testRunner.results;
      await testRunner.cleanup();
      
      flowResult.testResults = testResults;
      
      // Step 2: Check if tests passed
      if (testResults.failed.length === 0) {
        flowResult.status = 'success';
        flowResult.endTime = new Date().toISOString();
        return flowResult;
      }
      
      // Step 3: Upload artifacts for analysis
      console.log('  2. Uploading artifacts...');
      const uploader = new FirebaseUploader();
      const uploadResult = await uploader.uploadAllArtifacts();
      
      flowResult.uploadResult = uploadResult;
      
      // Step 4: AI Analysis
      console.log('  3. AI Analysis...');
      const analyzer = new AIAnalyzer();
      const analysis = await analyzer.analyzeTestRun(uploadResult, testResults);
      
      flowResult.analysis = analysis;
      
      // Step 5: Check confidence
      if (analysis.overallConfidence < this.confidenceThreshold) {
        console.log(`   ⚠️ Confidence (${analysis.overallConfidence}%) below threshold`);
        flowResult.status = 'low_confidence';
        flowResult.endTime = new Date().toISOString();
        return flowResult;
      }
      
      // Step 6: Apply fixes
      console.log('  4. Applying fixes...');
      const fixApplier = new FixApplier();
      const fixResult = await fixApplier.applyFixes(analysis);
      
      flowResult.fixResult = fixResult;
      
      // Step 7: Validate fixes
      if (fixResult.validation.passed) {
        console.log('  5. Fixes validated successfully');
        
        // Step 8: Re-run tests to confirm
        console.log('  6. Re-running tests...');
        const retestRunner = new TestRunner();
        await retestRunner.initialize();
        await retestRunner.executeTestFlow(flow);
        const retestResults = retestRunner.results;
        await retestRunner.cleanup();
        
        if (retestResults.failed.length === 0) {
          flowResult.status = 'success_after_fix';
          console.log(`   ✅ Fixes applied and verified`);
        } else {
          flowResult.status = 'fix_failed';
          console.log(`   ❌ Fixes didn't resolve all issues`);
          
          // Rollback if needed
          await fixApplier.rollbackIfNeeded({ passed: false });
        }
      } else {
        flowResult.status = 'validation_failed';
        console.log('   ❌ Fix validation failed');
        
        // Rollback
        await fixApplier.rollbackIfNeeded(fixResult.validation);
      }
      
    } catch (error) {
      console.error(`   💥 Error in flow execution:`, error.message);
      flowResult.status = 'error';
      flowResult.error = error.message;
      flowResult.stack = error.stack;
    }
    
    flowResult.endTime = new Date().toISOString();
    return flowResult;
  }

  async generateFinalReport() {
    const report = {
      pipelineRun: this.results,
      summary: {
        totalFlows: this.results.flows.length,
        successfulFlows: this.results.flows.filter(f => f.status.includes('success')).length,
        failedFlows: this.results.flows.filter(f => !f.status.includes('success')).length,
        totalAttempts: this.results.flows.reduce((sum, f) => sum + f.attempt, 0),
        duration: this.calculateDuration(this.results.startTime, new Date().toISOString())
      },
      recommendations: this.generateRecommendations()
    };
    
    const reportPath = path.join(__dirname, '../artifacts/final-report.json');
    await fs.ensureDir(path.dirname(reportPath));
    await fs.writeJson(reportPath, report, { spaces: 2 });
    
    console.log(`\n📊 Final report saved: ${reportPath}`);
    
    // Upload report to Firebase
    try {
      const uploader = new FirebaseUploader();
      await uploader.uploadFile(reportPath, 'final-report.json');
    } catch(e) {
        console.log('Could not upload report to Firebase. Did you create the service account file?');
    }
  }

  calculateDuration(start, end) {
    const startDate = new Date(start);
    const endDate = new Date(end);
    const diffMs = endDate - startDate;
    
    const minutes = Math.floor(diffMs / 60000);
    const seconds = Math.floor((diffMs % 60000) / 1000);
    
    return `${minutes}m ${seconds}s`;
  }

  generateRecommendations() {
    const recommendations = [];
    
    // Analyze patterns in failures
    const allFailures = this.results.flows.flatMap(f => f.testResults?.failed || []);
    
    const failureTypes = {};
    allFailures.forEach(f => {
      failureTypes[f.type] = (failureTypes[f.type] || 0) + 1;
    });
    
    // Generate recommendations based on failure patterns
    if (failureTypes['hardcoded_mismatch'] > 3) {
      recommendations.push('Consider implementing a centralized text management system');
    }
    
    if (failureTypes['element_not_found'] > 5) {
      recommendations.push('Improve element selectors and add better loading states');
    }
    
    if (this.results.flows.filter(f => f.status === 'low_confidence').length > 0) {
      recommendations.push('AI confidence is low for some issues. Review prompts and provide more context.');
    }
    
    return recommendations;
  }
}

// Run the pipeline if this file is executed directly
if (require.main === module) {
  const orchestrator = new PipelineOrchestrator();
  
  orchestrator.run().catch(async (error) => {
    console.error('🔥 Pipeline crashed:', error);
    
    // Save crash report
    const crashReport = {
      error: error.message,
      stack: error.stack,
      timestamp: new Date().toISOString()
    };
    
    await fs.ensureDir(path.dirname(path.join(__dirname, '../artifacts/crash-report.json')));
    await fs.writeJson(
      path.join(__dirname, '../artifacts/crash-report.json'),
      crashReport,
      { spaces: 2 }
    );
    
    process.exit(1);
  });
}

module.exports = PipelineOrchestrator;