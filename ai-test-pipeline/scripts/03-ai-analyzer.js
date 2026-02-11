const { GoogleGenerativeAI } = require('@google/generative-ai');
const fs = require('fs-extra');
const path = require('path');

class AIAnalyzer {
  constructor() {
    this.genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    this.model = this.genAI.getGenerativeModel({ 
      model: 'gemini-1.5-pro',
      generationConfig: {
        temperature: 0.1,
        topP: 0.8,
        topK: 40
      }
    });
  }

  async analyzeTestRun(uploadResult, testResults) {
    // Construct comprehensive context
    const context = await this.buildAnalysisContext(uploadResult, testResults);
    
    // Prepare prompt
    const prompt = this.createAnalysisPrompt(context);
    
    // Call AI
    const analysis = await this.callGeminiAPI(prompt);
    
    // Parse and validate response
    return this.parseAIResponse(analysis);
  }

  async buildAnalysisContext(uploadResult, testResults) {
    return {
      summary: {
        runId: uploadResult.runId,
        timestamp: new Date().toISOString(),
        totalTests: testResults.passed.length + testResults.failed.length,
        failures: testResults.failed.length,
        warnings: testResults.warnings.length
      },
      failures: testResults.failed,
      screenshots: uploadResult.artifacts.filter(a => a.type === 'screenshot'),
      appContext: {
        framework: 'React Native Web',
        testingScope: 'Functional and Visual',
        criticalFiles: ['App.js', 'components/**/*.js', 'screens/**/*.js']
      }
    };
  }

  createAnalysisPrompt(context) {
    return `
You are an expert React Native testing AI. Analyze these test results and provide actionable fixes.

## CONTEXT
- App: React Native (Web target)
- Test Run: ${context.summary.runId}
- Failures: ${context.summary.failures} of ${context.summary.totalTests}

## FAILURES TO ANALYZE
${JSON.stringify(context.failures, null, 2)}

## YOUR TASK
1. **Categorize each failure**:
   - VISUAL (UI rendering, layout)
   - FUNCTIONAL (interaction, logic)
   - CONTENT (text, localization)
   - PERFORMANCE (loading, responsiveness)

2. **For each failure, provide**:
   - Root cause analysis
   - Confidence score (0-100%)
   - Recommended fix with code examples

3. **Generate actionable patches**:
   - Exact file paths
   - Diff format changes
   - Risk assessment (low/medium/high)

## OUTPUT FORMAT
Return ONLY valid JSON:
{
  "analysisId": "uuid-string",
  "timestamp": "ISO-date",
  "overallConfidence": 95,
  "issues": [
    {
      "id": "issue-1",
      "type": "visual|functional|content|performance",
      "element": "CSS selector or component",
      "description": "Clear problem description",
      "rootCause": "Technical explanation",
      "confidence": 95,
      "severity": "critical|high|medium|low",
      "screenshots": ["url1", "url2"]
    }
  ],
  "fixes": [
    {
      "issueId": "issue-1",
      "file": "./src/components/Button.js",
      "originalCode": "Current code snippet",
      "fixedCode": "Corrected code snippet",
      "patch": "--- a/file.js\\n+++ b/file.js\\n@@ -1,5 +1,5 @@",
      "riskLevel": "low|medium|high",
      "estimatedEffort": "minutes|hours",
      "dependencies": ["file1.js", "file2.js"]
    }
  ],
  "recommendations": [
    "Specific action items",
    "Testing improvements",
    "Prevention strategies"
  ],
  "nextSteps": "retry|proceed|manual_review"
}

## IMPORTANT
- NEVER suggest changes to authentication or security code
- Flag any potential breaking changes as HIGH risk
- Include React Native best practices
- Consider web vs native differences
`;
  }

  async callGeminiAPI(prompt) {
    try {
      const result = await this.model.generateContent(prompt);
      const response = await result.response;
      return response.text();
    } catch (error) {
      console.error('Gemini API Error:', error);
      throw new Error(`AI analysis failed: ${error.message}`);
    }
  }

  parseAIResponse(response) {
    try {
      // Extract JSON from response (handling potential markdown)
      const jsonMatch = response.match(/```json\n([\s\S]*?)\n```/) || 
                       response.match(/({[\s\S]*})/);
      
      if (!jsonMatch) {
        throw new Error('No JSON found in AI response');
      }
      
      const parsed = JSON.parse(jsonMatch[1]);
      
      // Validate structure
      const required = ['analysisId', 'issues', 'fixes', 'overallConfidence'];
      for (const field of required) {
        if (!parsed[field]) {
          throw new Error(`Missing required field: ${field}`);
        }
      }
      
      return parsed;
    } catch (error) {
      console.error('Failed to parse AI response:', error);
      console.log('Raw response:', response);
      throw error;
    }
  }
}

module.exports = AIAnalyzer;