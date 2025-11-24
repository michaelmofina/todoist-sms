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
    const parsedResponse = await parseMessageWithClaude(messageBody);
    
    if (parsedResponse.action === 'create') {
      // Create tasks in Todoist
      const results = await createTodoistTasks(parsedResponse.tasks);
      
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
      
    } else if (parsedResponse.action === 'read') {
      // Get tasks from Todoist
      const tasks = await getTodoistTasks(parsedResponse.filter);
      
      if (tasks.length === 0) {
        let emptyMessage = 'No tasks found';
        if (parsedResponse.filter === 'today') emptyMessage = 'No tasks due today';
        if (parsedResponse.filter === 'tomorrow') emptyMessage = 'No tasks due tomorrow';
        if (parsedResponse.filter === 'overdue') emptyMessage = 'No overdue tasks';
        
        twiml.message(emptyMessage);
      } else {
        let taskMessage = `You have ${tasks.length} task${tasks.length !== 1 ? 's' : ''}:\n\n`;
        
        // Limit to 10 tasks to avoid SMS length limits
        const tasksToShow = tasks.slice(0, 10);
        
        tasksToShow.forEach(task => {
          taskMessage += `• ${task.content}`;
          if (task.due && task.due.date) {
            taskMessage += ` (${task.due.string || task.due.date})`;
          }
          if (task.priority > 1) {
            taskMessage += ` [p${task.priority}]`;
          }
          taskMessage += '\n';
        });
        
        if (tasks.length > 10) {
          taskMessage += `\n...and ${tasks.length - 10} more`;
        }
        
        twiml.message(taskMessage);
      }
    }
    
  } catch (error) {
    console.error('Error processing message:', error);
    twiml.message('Sorry, something went wrong. Please try again.');
  }
  
  res.type('text/xml').send(twiml.toString());
});

// Function to parse message with Claude
async function parseMessageWithClaude(messageText) {
  const systemPrompt = `You are a task assistant for Todoist. You handle both creating tasks and retrieving existing tasks.

First, determine if the user wants to:
1. CREATE tasks (adding new todos)
2. READ tasks (viewing existing todos)

Then respond with the appropriate JSON format:

FOR CREATING TASKS:
Return: {"action": "create", "tasks": [array of tasks]}

Each task should have:
- content (string): The task title/description
- due_string (string, optional): Natural language due date like "tomorrow", "next Monday", "in 3 days", etc.
- priority (number, optional): 1 (normal) to 4 (urgent)
- labels (array of strings, optional): Any relevant labels

FOR READING TASKS:
Return: {"action": "read", "filter": "filter string"}

Filter options:
- "today" - tasks due today
- "tomorrow" - tasks due tomorrow
- "overdue" - overdue tasks
- "all" - all active tasks
- "priority1" - p1 tasks only
- "priority2" - p2 tasks only
- "priority3" - p3 tasks only
- "priority4" - p4 tasks only

Examples:

Input: "I need to buy apples, avocados, tomatoes, and a new car and I need to do all that tomorrow"
Output: {"action": "create", "tasks": [
  {"content": "Buy apples", "due_string": "tomorrow"},
  {"content": "Buy avocados", "due_string": "tomorrow"},
  {"content": "Buy tomatoes", "due_string": "tomorrow"},
  {"content": "Buy a new car", "due_string": "tomorrow"}
]}

Input: "What's due today?"
Output: {"action": "read", "filter": "today"}

Input: "Show me my tasks"
Output: {"action": "read", "filter": "all"}

Input: "What do I need to do tomorrow?"
Output: {"action": "read", "filter": "tomorrow"}

Input: "What are my urgent tasks?"
Output: {"action": "read", "filter": "priority4"}

Input: "Show overdue tasks"
Output: {"action": "read", "filter": "overdue"}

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
  
  let responseText = message.content[0].text;
  console.log('Claude response:', responseText);
  
  // Remove markdown code blocks if present
  responseText = responseText.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
  
  // Parse JSON response
  const parsedResponse = JSON.parse(responseText);
  return parsedResponse;
}

// Function to get tasks from Todoist
async function getTodoistTasks(filter) {
  try {
    const response = await axios.get(
      'https://api.todoist.com/rest/v2/tasks',
      {
        headers: {
          'Authorization': `Bearer ${TODOIST_API_TOKEN}`
        }
      }
    );
    
    let tasks = response.data;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    
    // Filter tasks based on the filter parameter
    switch(filter) {
      case 'today':
        tasks = tasks.filter(task => {
          if (!task.due || !task.due.date) return false;
          const dueDate = new Date(task.due.date);
          dueDate.setHours(0, 0, 0, 0);
          return dueDate.getTime() === today.getTime();
        });
        break;
      
      case 'tomorrow':
        tasks = tasks.filter(task => {
          if (!task.due || !task.due.date) return false;
          const dueDate = new Date(task.due.date);
          dueDate.setHours(0, 0, 0, 0);
          return dueDate.getTime() === tomorrow.getTime();
        });
        break;
      
      case 'overdue':
        tasks = tasks.filter(task => {
          if (!task.due || !task.due.date) return false;
          const dueDate = new Date(task.due.date);
          dueDate.setHours(0, 0, 0, 0);
          return dueDate.getTime() < today.getTime();
        });
        break;
      
      case 'priority1':
        tasks = tasks.filter(task => task.priority === 1);
        break;
      
      case 'priority2':
        tasks = tasks.filter(task => task.priority === 2);
        break;
      
      case 'priority3':
        tasks = tasks.filter(task => task.priority === 3);
        break;
      
      case 'priority4':
        tasks = tasks.filter(task => task.priority === 4);
        break;
      
      case 'all':
      default:
        // Return all tasks (already have them)
        break;
    }
    
    return tasks;
    
  } catch (error) {
    console.error('Failed to get tasks:', error.response?.data || error.message);
    throw error;
  }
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
