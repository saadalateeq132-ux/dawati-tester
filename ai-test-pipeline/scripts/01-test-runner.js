const path = require('path');
const { chromium } = require('playwright');
const fs = require('fs-extra');
const http = require('http');

// Load environment variables
try {
  require('dotenv').config({ 
    path: path.resolve(__dirname, '..', '.env') 
  });
  
  if (!process.env.APP_URL) {
    throw new Error('APP_URL is not defined in .env file');
  }
} catch (error) {
  console.error('Error loading environment variables:', error.message);
  process.exit(1);
}

// Load configuration
let config;
try {
  config = require('../config/test-flows.json');
  if (!config.flows || !Array.isArray(config.flows)) {
    throw new Error('Invalid test-flows.json format. Expected "flows" array.');
  }
} catch (error) {
  console.error('Error loading test configuration:', error.message);
  process.exit(1);
}

// Waits for the application server to be responsive.
async function waitForApp(url, timeout = 60000) {
  console.log(`Waiting for app to be ready at ${url}...`);
  const start = Date.now();
  while (true) {
      try {
          await new Promise((resolve, reject) => {
              const req = http.get(url, (res) => {
                  console.log(`  ... app responded with status ${res.statusCode}`);
                  res.resume(); // Consume response data
                  resolve();
              });
              req.on('error', (err) => reject(err));
              req.setTimeout(1000, () => { // 1-second timeout for the request
                  req.destroy();
                  reject(new Error('Request timed out'));
              });
          });
          console.log('✅ App is ready!');
          return;
      } catch (error) {
          if (Date.now() - start > timeout) {
              console.error(`Timeout waiting for app. Last error: ${error.message}`);
              throw new Error(`App at ${url} was not ready within ${timeout / 1000}s.`);
          }
          await new Promise(resolve => setTimeout(resolve, 1000)); // Wait 1 second before retrying
      }
  }
}

class TestRunner {
  constructor() {
    this.browser = null;
    this.page = null;
    this.results = {
      passed: [],
      failed: [],
      warnings: [],
      startTime: null,
      endTime: null,
      duration: null
    };
  }

  async initialize() {
    try {
      // Wait for the app to be responsive before doing anything else.
      await waitForApp(process.env.APP_URL, 60000); // Wait for up to 60 seconds.

      console.log('Initializing browser...');
      const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
      if (executablePath) {
        console.log(`Using Chromium from PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH: ${executablePath}`);
      } else {
        console.log('Using Playwright default Chromium executable');
      }

      this.browser = await chromium.launch({ 
        headless: true,
        executablePath: executablePath || undefined,
        timeout: 30000
      });
      this.page = await this.browser.newPage();
      
      // Set default timeout
      this.page.setDefaultTimeout(10000);
      this.page.setDefaultNavigationTimeout(30000);
      
      console.log(`Navigating to ${process.env.APP_URL}...`);
      await this.page.goto(process.env.APP_URL, { waitUntil: 'networkidle' });
      
      // Ensure directories exist
      await fs.ensureDir(path.join(__dirname, '../artifacts/screenshots'));
      await fs.ensureDir(path.join(__dirname, '../artifacts/logs'));
      
      this.results.startTime = new Date().toISOString();
      
    } catch (error) {
      console.error('Failed to initialize:', error.message);
      throw error;
    }
  }

  async executeTestFlow(flow) {
    console.log(`\n=== Executing flow: ${flow.name} ===`);
    
    for (const step of flow.steps) {
      console.log(`  Step: ${step.name}`);
      
      try {
        // Navigate if URL provided
        if (step.url) {
          const fullUrl = `${process.env.APP_URL}${step.url}`;
          console.log(`    Navigating to: ${fullUrl}`);
          await this.page.goto(fullUrl, { waitUntil: 'networkidle' });
        }

        // Wait for element if specified
        if (step.waitFor) {
          console.log(`    Waiting for selector: ${step.waitFor}`);
          await this.page.waitForSelector(step.waitFor, { 
            timeout: step.timeout || 5000,
            state: 'visible'
          });
        }

        // Execute actions
        if (step.actions) {
          console.log(`    Executing ${step.actions.length} action(s)`);
          for (const action of step.actions) {
            await this.executeAction(action);
            // Small delay between actions
            await this.page.waitForTimeout(200);
          }
        }

        // Take screenshots
        if (step.screenshot) {
          const screenshotName = await this.captureScreenshot(flow.name, step.name);
          console.log(`    Screenshot saved: ${screenshotName}`);
        }

        // Perform checks
        if (step.checks) {
          await this.performChecks(step.checks, flow.name, step.name);
        }

        // Log success
        this.results.passed.push({
          flow: flow.name,
          step: step.name,
          timestamp: new Date().toISOString()
        });

      } catch (error) {
        console.error(`    ❌ Error in step "${step.name}":`, error.message);
        
        this.results.failed.push({
          flow: flow.name,
          step: step.name,
          error: error.message,
          timestamp: new Date().toISOString(),
          stack: error.stack
        });
        
        // Capture error screenshot
        await this.captureScreenshot(flow.name, `${step.name}_ERROR`);
        
        // If step has continueOnError, proceed, otherwise you might want to stop
        if (step.continueOnError !== true) {
          throw error;
        }
      }
    }
  }

  async executeAction(action) {
    const { type, selector, value, waitAfter = 100 } = action;
    
    try {
      // Wait for element to be visible before action
      await this.page.waitForSelector(selector, { state: 'visible', timeout: 5000 });
      
      switch(type) {
        case 'click':
          await this.page.click(selector);
          break;
        case 'type':
          await this.page.fill(selector, value);
          break;
        case 'select':
          await this.page.selectOption(selector, value);
          break;
        case 'hover':
          await this.page.hover(selector);
          break;
        case 'scroll':
          await this.page.evaluate((sel) => {
            const element = document.querySelector(sel);
            if (element) {
              element.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
          }, selector);
          break;
        default:
          console.warn(`Unknown action type: ${type}`);
      }
      
      // Optional wait after action
      if (waitAfter > 0) {
        await this.page.waitForTimeout(waitAfter);
      }
      
    } catch (error) {
      throw new Error(`Action ${type} failed on selector "${selector}": ${error.message}`);
    }
  }

  async performChecks(checks, flowName, stepName) {
    for (const check of checks) {
      const { type, selector, expected, description } = check;
      
      try {
        // Wait for element before checking
        await this.page.waitForSelector(selector, { timeout: 3000 });
        
        switch(type) {
          case 'text_exists':
            const text = await this.page.textContent(selector);
            if (!text.includes(expected)) {
              this.results.failed.push({
                type: 'text_mismatch',
                flow: flowName,
                step: stepName,
                element: selector,
                expected,
                actual: text,
                description,
                timestamp: new Date().toISOString()
              });
              throw new Error(`Text check failed: Expected "${expected}" in "${text}"`);
            }
            break;
            
          case 'element_visible':
            const isVisible = await this.page.isVisible(selector);
            if (!isVisible) {
              this.results.failed.push({
                type: 'element_not_found',
                flow: flowName,
                step: stepName,
                element: selector,
                description,
                timestamp: new Date().toISOString()
              });
              throw new Error(`Element not visible: ${selector}`);
            }
            break;
            
          case 'hardcoded_value':
            const value = await this.page.getAttribute(selector, 'value') || 
                         await this.page.textContent(selector);
            if (value !== expected) {
              this.results.failed.push({
                type: 'hardcoded_mismatch',
                flow: flowName,
                step: stepName,
                element: selector,
                expected,
                actual: value,
                severity: 'high',
                description,
                timestamp: new Date().toISOString()
              });
              throw new Error(`Hardcoded value mismatch: Expected "${expected}", got "${value}"`);
            }
            break;
            
          default:
            console.warn(`Unknown check type: ${type}`);
        }
        
      } catch (error) {
        // If the check itself throws (like element not found), rethrow
        if (!error.message.includes('check failed')) {
          throw error;
        }
      }
    }
  }

  async captureScreenshot(flowName, stepName) {
    try {
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const safeFlowName = flowName.replace(/[^a-z0-9]/gi, '_');
      const safeStepName = stepName.replace(/[^a-z0-9]/gi, '_');
      const filename = `${safeFlowName}_${safeStepName}_${timestamp}.png`;
      const filepath = path.join(__dirname, '../artifacts/screenshots', filename);
      
      await this.page.screenshot({ 
        path: filepath, 
        fullPage: true
      });
      
      return filename;
    } catch (error) {
      console.error('Failed to capture screenshot:', error.message);
      return null;
    }
  }

  async runAllFlows() {
    try {
      await this.initialize();
      
      for (const flow of config.flows) {
        await this.executeTestFlow(flow);
      }
      
      return this.results;
      
    } catch (error) {
      console.error('Test execution failed:', error);
      throw error;
    } finally {
      await this.cleanup();
    }
  }

  async cleanup() {
    this.results.endTime = new Date().toISOString();
    this.results.duration = 
      new Date(this.results.endTime) - new Date(this.results.startTime);
    
    // Save results
    const resultsPath = path.join(__dirname, '../artifacts/logs/test-results.json');
    await fs.writeJson(resultsPath, this.results, { spaces: 2 });
    
    // Generate summary
    this.generateSummary();
    
    if (this.browser) {
      await this.browser.close();
    }
  }

  generateSummary() {
    const totalTests = this.results.passed.length + this.results.failed.length;
    const passRate = totalTests > 0 ? 
      (this.results.passed.length / totalTests * 100).toFixed(2) : 0;
    
    console.log('\n' + '='.repeat(50));
    console.log('TEST SUMMARY');
    console.log('='.repeat(50));
    console.log(`Total Tests: ${totalTests}`);
    console.log(`Passed: ${this.results.passed.length}`);
    console.log(`Failed: ${this.results.failed.length}`);
    console.log(`Pass Rate: ${passRate}%`);
    console.log(`Duration: ${this.results.duration}ms`);
    
    if (this.results.failed.length > 0) {
      console.log('\nFailed Tests:');
      this.results.failed.forEach((fail, index) => {
        console.log(`  ${index + 1}. ${fail.flow} > ${fail.step}: ${fail.error}`);
      });
    }
  }
}

// If this file is run directly, execute the tests
if (require.main === module) {
  (async () => {
    const runner = new TestRunner();
    try {
      await runner.runAllFlows();
      process.exit(runner.results.failed.length > 0 ? 1 : 0);
    } catch (error) {
      console.error('Unhandled error in test runner:', error);
      process.exit(1);
    }
  })();
}

module.exports = TestRunner;
