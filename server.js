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

// Simple in-memory store for pending confirmations
// In production, you'd want to use Redis or similar
const pendingConfirmations = new Map();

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
    
    // Check if there's a pending confirmation for this user
    const pendingAction = pendingConfirmations.get(fromNumber);
    
    // Get user's projects for smart routing
    const projects = await getTodoistProjects();
    
    // Parse the message with Claude
    const parsedResponse = await parseMessageWithClaude(messageBody, projects);
    
    // Handle confirmation responses
    if (parsedResponse.action === 'confirm' && pendingAction) {
      // User confirmed the deletion
      const result = await deleteTodoistTasks(pendingAction.filter);
      pendingConfirmations.delete(fromNumber);
      
      if (result.success) {
        if (result.count === 0) {
          twiml.message("No tasks found to delete.");
        } else if (result.count === result.total) {
          twiml.message(`✓ Deleted ${result.count} task${result.count !== 1 ? 's' : ''}`);
        } else {
          twiml.message(`✓ Deleted ${result.count} of ${result.total} task${result.total !== 1 ? 's' : ''}`);
        }
      } else {
        twiml.message("Sorry, I couldn't delete those tasks. Please try again.");
      }
      
    } else if (parsedResponse.action === 'cancel' && pendingAction) {
      // User canceled the deletion
      pendingConfirmations.delete(fromNumber);
      twiml.message("No problem, I cancelled that. Your tasks are safe.");
      
    } else if (parsedResponse.action === 'confirm' && !pendingAction) {
      // User said "yes" but there's nothing to confirm
      twiml.message("I'm not sure what you're confirming. Can you clarify?");
      
    } else if (parsedResponse.action === 'cancel' && !pendingAction) {
      // User said "no" but there's nothing to cancel
      twiml.message("No problem! How can I help you?");
      
    } else if (parsedResponse.action === 'create') {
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
        if (parsedResponse.filter === 'today') emptyMessage = "You're all clear for today! Nothing on your plate.";
        if (parsedResponse.filter === 'tomorrow') emptyMessage = "Tomorrow's looking empty - no tasks scheduled yet.";
        if (parsedResponse.filter === 'overdue') emptyMessage = "Great news - nothing overdue! You're all caught up.";
        
        twiml.message(emptyMessage);
      } else {
        // Create conversational summary using Claude with timeout protection
        try {
          const summaryPromise = createConversationalSummary(tasks, parsedResponse.filter);
          const timeoutPromise = new Promise((_, reject) => 
            setTimeout(() => reject(new Error('Summary timeout')), 8000)
          );
          
          const summary = await Promise.race([summaryPromise, timeoutPromise]);
          twiml.message(summary);
        } catch (summaryError) {
          console.error('Summary generation failed, using fallback:', summaryError);
          // Fallback to simple list if summary fails
          let fallbackMessage = `You have ${tasks.length} task${tasks.length !== 1 ? 's' : ''}`;
          if (parsedResponse.filter === 'today') fallbackMessage += ' due today';
          if (parsedResponse.filter === 'tomorrow') fallbackMessage += ' due tomorrow';
          if (parsedResponse.filter === 'overdue') fallbackMessage += ' overdue';
          twiml.message(fallbackMessage);
        }
      }
    } else if (parsedResponse.action === 'complete') {
      // Complete tasks in Todoist
      const result = await completeTodoistTasks(parsedResponse.filter);
      
      if (result.success) {
        if (result.count === 0) {
          twiml.message("No tasks found to complete.");
        } else if (result.count === result.total) {
          twiml.message(`✓ Completed ${result.count} task${result.count !== 1 ? 's' : ''}! Nice work!`);
        } else {
          twiml.message(`✓ Completed ${result.count} of ${result.total} task${result.total !== 1 ? 's' : ''}`);
        }
      } else {
        twiml.message("Sorry, I couldn't complete those tasks. Please try again.");
      }
      
    } else if (parsedResponse.action === 'delete') {
      // Store the pending deletion and ask for confirmation
      const tasks = await getTodoistTasks(parsedResponse.filter);
      
      if (tasks.length === 0) {
        twiml.message("No tasks found to delete.");
      } else {
        // Store the pending action
        pendingConfirmations.set(fromNumber, {
          action: 'delete',
          filter: parsedResponse.filter,
          timestamp: Date.now()
        });
        
        // Set a timeout to auto-cancel after 2 minutes
        setTimeout(() => {
          if (pendingConfirmations.has(fromNumber)) {
            pendingConfirmations.delete(fromNumber);
          }
        }, 120000); // 2 minutes
        
        let filterName = parsedResponse.filter;
        if (filterName === 'sms') filterName = 'SMS labeled';
        if (filterName === 'all') filterName = 'ALL';
        
        twiml.message(`⚠️ Are you sure you want to delete ${tasks.length} ${filterName} task${tasks.length !== 1 ? 's' : ''}? This can't be undone.\n\nReply "yes" to confirm or "no" to cancel.`);
      }
    }
    
  } catch (error) {
    console.error('Error processing message:', error);
    twiml.message('Sorry, something went wrong. Please try again.');
  }
  
  res.type('text/xml').send(twiml.toString());
});

// Function to parse message with Claude
async function parseMessageWithClaude(messageText, projects = []) {
  const systemPrompt = `You are a task assistant for Todoist. You handle creating, retrieving, completing, and deleting tasks.

First, determine if the user wants to:
1. CREATE tasks (adding new todos)
2. READ tasks (viewing existing todos)
3. COMPLETE tasks (marking tasks as done)
4. DELETE tasks (removing tasks permanently)
5. CONFIRM (confirming a previous delete action with "yes" or similar)
6. CANCEL (canceling a previous delete action with "no" or similar)

Then respond with the appropriate JSON format:

FOR CREATING TASKS:
Return: {"action": "create", "tasks": [array of tasks]}

Each task should have:
- content (string): The task title/description - keep this SHORT (under 60 chars)
- description (string, optional): Add a description ONLY if the task is complex and needs more context. Use this for tasks with multiple steps, specific requirements, or important details that won't fit in the title.
- project_id (string, optional): The ID of the project this task belongs to. Look at the available projects and intelligently match the task to the most appropriate project based on the task content and project name. If no good match is found, omit this field (task will go to inbox).
- due_string (string, optional): Natural language due date like "tomorrow", "next Monday", "in 3 days", etc.
- priority (number, optional): 1 (normal) to 4 (urgent)
- labels (array of strings, optional): Any relevant labels from the user's message

IMPORTANT: ALL tasks must include "SMS" in the labels array (e.g., "labels": ["SMS"] or "labels": ["SMS", "urgent"])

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

FOR COMPLETING TASKS:
Return: {"action": "complete", "filter": "filter string"}

Filter options (same as read/delete):
- "today" - complete today's tasks
- "tomorrow" - complete tomorrow's tasks
- "overdue" - complete overdue tasks
- "sms" - complete all tasks with SMS label
- "all" - complete all tasks

FOR DELETING TASKS:
Return: {"action": "delete", "filter": "filter string"}

Filter options:
- "today" - delete today's tasks
- "tomorrow" - delete tomorrow's tasks
- "overdue" - delete overdue tasks
- "sms" - delete all tasks with SMS label
- "all" - delete all tasks (use with extreme caution)

FOR CONFIRMING DELETE:
Return: {"action": "confirm"}

Use when user responds with affirmative answers like: "yes", "yeah", "yep", "confirm", "do it", "go ahead", etc.

FOR CANCELING DELETE:
Return: {"action": "cancel"}

Use when user responds with negative answers like: "no", "nope", "cancel", "nevermind", "don't", etc.

Examples:

Input: "I need to buy apples, avocados, tomatoes, and a new car and I need to do all that tomorrow"
Output: {"action": "create", "tasks": [
  {"content": "Buy apples", "due_string": "tomorrow", "labels": ["SMS"]},
  {"content": "Buy avocados", "due_string": "tomorrow", "labels": ["SMS"]},
  {"content": "Buy tomatoes", "due_string": "tomorrow", "labels": ["SMS"]},
  {"content": "Buy a new car", "due_string": "tomorrow", "labels": ["SMS"]}
]}

Input: "What's due today?"
Output: {"action": "read", "filter": "today"}

Input: "Complete all my SMS tasks"
Output: {"action": "complete", "filter": "sms"}

Input: "Mark today's tasks as done"
Output: {"action": "complete", "filter": "today"}

Input: "Finish the overdue tasks"
Output: {"action": "complete", "filter": "overdue"}

Input: "Delete all SMS tasks"
Output: {"action": "delete", "filter": "sms"}

Input: "Remove tasks labelled SMS"
Output: {"action": "delete", "filter": "sms"}

Input: "yes"
Output: {"action": "confirm"}

Input: "yeah go ahead"
Output: {"action": "confirm"}

Input: "no"
Output: {"action": "cancel"}

Input: "nevermind"
Output: {"action": "cancel"}

Return ONLY valid JSON, no explanation.`;

  // Build projects context if available
  let projectsContext = '';
  if (projects && projects.length > 0) {
    projectsContext = '\n\nAvailable projects:\n';
    projects.forEach(project => {
      projectsContext += `- "${project.name}" (id: "${project.id}")\n`;
    });
    projectsContext += '\nMatch tasks to projects based on keywords and context. For example:\n';
    projectsContext += '- "Buy milk" → Groceries project (if it exists)\n';
    projectsContext += '- "Write blog post" → Blog or Writing project (if it exists)\n';
    projectsContext += '- "Call client" → Work or Client Management project (if it exists)\n';
    projectsContext += '- If no clear match, omit project_id (will go to inbox)\n';
  }

  const message = await anthropic.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 1024,
    system: systemPrompt + projectsContext,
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

// Function to create a conversational summary of tasks
async function createConversationalSummary(tasks, filter) {
  const systemPrompt = `You are a helpful personal assistant. Your job is to summarize a list of Todoist tasks in a warm, conversational, and helpful way.

Guidelines:
- Be friendly and natural, like a real assistant
- Highlight the most important tasks (priority 4 = urgent/p4, priority 3 = high/p3)
- Mention overdue tasks if present
- Keep it concise but informative
- End with a helpful question or offer (e.g., "Would you like me to list everything?" or "Should I help you tackle the urgent ones first?")
- Use natural language, contractions, and a warm tone
- Don't use bullet points or formal lists in your response
- Reference specific task names naturally in your summary

Priority levels:
- p4 = urgent/most important
- p3 = high priority
- p2 = medium priority
- p1 = normal priority

Examples of good summaries:

Example 1 (many tasks):
"You've got 18 tasks due today! The most important one is 'Custom pages' which is marked urgent. You also have a few overdue items like 'Share my demo'. Would you like me to list all of them, or just focus on the urgent ones?"

Example 2 (few tasks):
"You have 3 tasks due tomorrow: call mom, buy groceries, and finish the report. Nothing too urgent, but the report is marked as high priority. Want me to remind you about these tomorrow morning?"

Example 3 (no urgent tasks):
"Good news - you've got 5 tasks due today, but nothing urgent. Most important is probably 'Review design mockups'. Looks manageable! Need any details?"

Example 4 (overdue focus):
"You have 4 overdue tasks that need attention. The urgent one is 'Submit expense report' from last week. Want me to help you prioritize what to tackle first?"`;

  const taskList = tasks.map(task => {
    let taskStr = `- "${task.content}"`;
    if (task.priority > 1) taskStr += ` (p${task.priority})`;
    if (task.due) {
      const dueDate = new Date(task.due.date);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (dueDate < today) taskStr += ' [OVERDUE]';
    }
    return taskStr;
  }).join('\n');

  const prompt = `I'm looking at tasks with filter: "${filter}"

Here are the ${tasks.length} tasks:
${taskList}

Create a warm, conversational summary for the user. Be helpful and natural.`;

  const message = await anthropic.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 300,
    system: systemPrompt,
    messages: [
      {
        role: 'user',
        content: prompt
      }
    ]
  });

  return message.content[0].text;
}

// Function to get all projects from Todoist
async function getTodoistProjects() {
  try {
    const response = await axios.get(
      'https://api.todoist.com/rest/v2/projects',
      {
        headers: {
          'Authorization': `Bearer ${TODOIST_API_TOKEN}`
        }
      }
    );
    return response.data;
  } catch (error) {
    console.error('Failed to get projects:', error.response?.data || error.message);
    return [];
  }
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
      
      case 'sms':
        tasks = tasks.filter(task => task.labels && task.labels.includes('SMS'));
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

// Function to complete tasks in Todoist
async function completeTodoistTasks(filter) {
  try {
    // First, get the tasks to complete
    const tasks = await getTodoistTasks(filter);
    
    if (tasks.length === 0) {
      return { count: 0, success: true };
    }
    
    // Complete each task
    let completedCount = 0;
    for (const task of tasks) {
      try {
        await axios.post(
          `https://api.todoist.com/rest/v2/tasks/${task.id}/close`,
          {},
          {
            headers: {
              'Authorization': `Bearer ${TODOIST_API_TOKEN}`
            }
          }
        );
        completedCount++;
        console.log(`Completed task: ${task.content}`);
      } catch (error) {
        console.error(`Failed to complete task "${task.content}":`, error.response?.data || error.message);
      }
    }
    
    return { count: completedCount, success: true, total: tasks.length };
    
  } catch (error) {
    console.error('Failed to complete tasks:', error.response?.data || error.message);
    return { count: 0, success: false, error: error.message };
  }
}

// Function to delete tasks from Todoist
async function deleteTodoistTasks(filter) {
  try {
    // First, get the tasks to delete
    const tasks = await getTodoistTasks(filter);
    
    if (tasks.length === 0) {
      return { count: 0, success: true };
    }
    
    // Delete each task
    let deletedCount = 0;
    for (const task of tasks) {
      try {
        await axios.delete(
          `https://api.todoist.com/rest/v2/tasks/${task.id}`,
          {
            headers: {
              'Authorization': `Bearer ${TODOIST_API_TOKEN}`
            }
          }
        );
        deletedCount++;
        console.log(`Deleted task: ${task.content}`);
      } catch (error) {
        console.error(`Failed to delete task "${task.content}":`, error.response?.data || error.message);
      }
    }
    
    return { count: deletedCount, success: true, total: tasks.length };
    
  } catch (error) {
    console.error('Failed to delete tasks:', error.response?.data || error.message);
    return { count: 0, success: false, error: error.message };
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
      
      if (task.description) {
        todoistTask.description = task.description;
      }
      
      if (task.project_id) {
        todoistTask.project_id = task.project_id;
      }
      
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
