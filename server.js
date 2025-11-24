const express = require('express');
const twilio = require('twilio');
const Anthropic = require('@anthropic-ai/sdk');
const axios = require('axios');

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

// Environment variables (you'll set these in Railway)
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const TODOIST_API_TOKEN = process.env.TODOIST_API_TOKEN;
const YOUR_PHONE_NUMBER = process.env.YOUR_PHONE_NUMBER; // Format: +1234567890

const anthropic = new Anthropic({
  apiKey: ANTHROPIC_API_KEY,
});

// Health check endpoint
app.get('/', (req, res) => {
  res.send('Todoist SMS is running!');
});

// Main endpoint that receives texts from Twilio
app.post('/sms', async (req, res) => {
  const twiml = new twilio.twiml.MessagingResponse();
  
  try {
    const fromNumber = req.body.From;
    const messageBody = req.body.Body;
    
    // Security: only accept messages from your phone number
    if (fromNumber !== YOUR_PHONE_NUMBER) {
      twiml.message('Unauthorized');
      return res.type('text/xml').send(twiml.toString());
    }
    
    console.log(`Received message from ${fromNumber}: ${messageBody}`);
    
    // Parse the message with Claude
    const tasks = await parseMessageWithClaude(messageBody);
    
    // Create tasks in Todoist
    const results = await createTodoistTasks(tasks);
    
    // Send confirmation back
    const successCount = results.filter(r => r.success).length;
    const failCount = results.filter(r => !r.success).length;
    
    let confirmationMessage = `✓ Created ${successCount} task${successCount !== 1 ? 's' : ''}`;
    if (failCount > 0) {
      confirmationMessage += ` (${failCount} failed)`;
    }
    
    // Add brief details about what was created
    const successfulTasks = results.filter(r => r.success);
    if (successfulTasks.length > 0 && successfulTasks.length <= 5) {
      confirmationMessage += '\n\n';
      successfulTasks.forEach(task => {
        confirmationMessage += `• ${task.title}`;
        if (task.dueDate) {
          confirmationMessage += ` (${task.dueDate})`;
        }
        confirmationMessage += '\n';
      });
    }
    
    twiml.message(confirmationMessage);
    
  } catch (error) {
    console.error('Error processing message:', error);
    twiml.message('Sorry, something went wrong. Please try again.');
  }
  
  res.type('text/xml').send(twiml.toString());
});

// Function to parse message with Claude
async function parseMessageWithClaude(messageText) {
  const systemPrompt = `You are a task parser for Todoist. Your job is to extract individual tasks from a user's message.

Parse the message and return a JSON array of tasks. Each task should have:
- content (string): The task title/description
- due_string (string, optional): Natural language due date like "tomorrow", "next Monday", "in 3 days", etc.
- priority (number, optional): 1 (normal) to 4 (urgent)
- labels (array of strings, optional): Any relevant labels

Rules:
1. Break compound messages into separate tasks (e.g., "buy apples, oranges, and milk" = 3 tasks)
2. If a due date applies to multiple tasks, apply it to all of them
3. Keep task titles concise but clear
4. Don't add extra information that wasn't in the message
5. If the message is a single task, return an array with one task
6. Common patterns:
   - Lists with "and": "buy X, Y, and Z" → 3 tasks
   - Lists with commas: "do X, Y, Z" → 3 tasks
   - Single task: "remind me to do X" → 1 task

Examples:

Input: "I need to buy apples, avocados, tomatoes, and a new car and I need to do all that tomorrow"
Output: [
  {"content": "Buy apples", "due_string": "tomorrow"},
  {"content": "Buy avocados", "due_string": "tomorrow"},
  {"content": "Buy tomatoes", "due_string": "tomorrow"},
  {"content": "Buy a new car", "due_string": "tomorrow"}
]

Input: "Call mom next week"
Output: [
  {"content": "Call mom", "due_string": "next week"}
]

Input: "urgent: email client, schedule meeting, and finish report by friday"
Output: [
  {"content": "Email client", "due_string": "friday", "priority": 4},
  {"content": "Schedule meeting", "due_string": "friday", "priority": 4},
  {"content": "Finish report", "due_string": "friday", "priority": 4}
]

Return ONLY valid JSON, no explanation.`;

  const message = await anthropic.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 1024,
    system: systemPrompt,
    messages: [
      {
        role: 'user',
        content: messageText
      }
    ]
  });
  
  const responseText = message.content[0].text;
  console.log('Claude response:', responseText);
  
  // Parse JSON response
  const tasks = JSON.parse(responseText);
  return tasks;
}

// Function to create tasks in Todoist
async function createTodoistTasks(tasks) {
  const results = [];
  
  for (const task of tasks) {
    try {
      const todoistTask = {
        content: task.content,
      };
      
      if (task.due_string) {
        todoistTask.due_string = task.due_string;
      }
      
      if (task.priority) {
        todoistTask.priority = task.priority;
      }
      
      if (task.labels && task.labels.length > 0) {
        todoistTask.labels = task.labels;
      }
      
      const response = await axios.post(
        'https://api.todoist.com/rest/v2/tasks',
        todoistTask,
        {
          headers: {
            'Authorization': `Bearer ${TODOIST_API_TOKEN}`,
            'Content-Type': 'application/json'
          }
        }
      );
      
      console.log(`Created task: ${task.content}`);
      results.push({
        success: true,
        title: task.content,
        dueDate: task.due_string || null
      });
      
    } catch (error) {
      console.error(`Failed to create task "${task.content}":`, error.response?.data || error.message);
      results.push({
        success: false,
        title: task.content,
        error: error.message
      });
    }
  }
  
  return results;
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
