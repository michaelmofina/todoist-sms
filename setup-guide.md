# Text-to-Todoist Setup Guide

Text your tasks to a phone number and they'll automatically appear in Todoist with smart project routing, AI parsing, and more.

Created by Michael Mofina at Doist.

---

## What This Does

- 📱 **Text to add tasks**: "Buy milk, eggs, and bread tomorrow" creates 3 tasks
- 🎯 **Smart project routing**: Grocery items → Groceries project automatically
- ✅ **Complete tasks**: "I bought the milk" → marks it as done
- 🗑️ **Delete with confirmation**: "Delete my SMS tasks" → asks for confirmation first
- 📋 **Get summaries**: "What's due today?" → conversational summary of your tasks
- 🤖 **AI-powered**: Claude understands natural language and complex requests

---

## Setup Time: ~30 minutes

You'll need to sign up for a few services and do some copy-pasting. No coding required!

---

## Cost

- **Twilio**: ~$1-2/month (phone number + messages)
- **Anthropic API**: ~$5-10/month (AI processing, about $0.01 per message)
- **Railway**: $0-5/month (hosting)
- **Total**: ~$6-17/month

---

## Step 1: Get Your Todoist API Token

1. Go to [Todoist Settings → Integrations](https://todoist.com/app/settings/integrations)
2. Scroll down to "Developer"
3. Copy your API token
4. **Save it somewhere** - you'll need it later

---

## Step 2: Sign Up for Anthropic (Claude AI)

1. Go to [console.anthropic.com](https://console.anthropic.com)
2. Sign up for an account
3. Go to "API Keys" 
4. Click "Create Key"
5. Name it: "Todoist SMS Parser"
6. **Copy the API key and save it**
7. Go to Settings → Billing and add $5-10 in credits

---

## Step 3: Sign Up for Twilio (SMS)

1. Go to [twilio.com/try-twilio](https://www.twilio.com/try-twilio)
2. Sign up for an account
3. Complete phone verification

### Verify Your Account (Important!)

Twilio requires verification before you can send/receive real SMS. This can take 1-2 business days.

1. In Twilio Console, look for verification prompts
2. Provide business information:
   - **Use Case**: "Personal productivity automation"
   - **How you'll use Twilio**: "Receiving SMS messages to create tasks in a todo app"
3. Wait for approval (check your email)

### Get Your Twilio Credentials

Once approved:

1. Go to [Twilio Console](https://console.twilio.com)
2. Find your **Account SID** and **Auth Token** on the dashboard
3. **Save both of these**

### Buy a Phone Number

1. In Twilio Console → Phone Numbers → Manage → Buy a number
2. Select your country
3. Check "SMS" capability
4. Buy a number (costs ~$1/month)
5. **Save this phone number** - this is what you'll text to

---

## Step 4: Get the Code

1. Go to [github.com/michaelmofina/todoist-sms](https://github.com/michaelmofina/todoist-sms)
2. Click the green "Code" button → "Download ZIP"
3. Unzip the folder
4. You'll need two files: `server.js` and `package.json`

---

## Step 5: Create Your GitHub Repository

1. Go to [github.com/new](https://github.com/new)
2. Repository name: `todoist-sms`
3. Make it **Private**
4. Click "Create repository"
5. Click "uploading an existing file"
6. Upload `server.js` and `package.json`
7. Click "Commit changes"

---

## Step 6: Deploy to Railway

### Sign Up

1. Go to [railway.app](https://railway.app)
2. Sign up with GitHub

### Deploy Your Code

1. Click "New Project"
2. Select "Deploy from GitHub repo"
3. Authorize Railway to access GitHub
4. Select your `todoist-sms` repository
5. Railway will start deploying

### Add Environment Variables

This is where you paste all those tokens you saved!

1. In Railway, click on your project
2. Click the "Variables" tab
3. Click "New Variable" and add each of these:

```
TWILIO_AUTH_TOKEN=paste_your_twilio_auth_token_here
ANTHROPIC_API_KEY=paste_your_anthropic_api_key_here
TODOIST_API_TOKEN=paste_your_todoist_api_token_here
YOUR_PHONE_NUMBER=+14165551234
```

**Important**: 
- Replace the values with your actual tokens
- For `YOUR_PHONE_NUMBER`, use YOUR phone number (not the Twilio number)
- Format: `+1` followed by your 10-digit number, no spaces
- Example: `+14165551234`

4. The app will automatically redeploy

### Generate Your Domain

1. Click "Settings" tab
2. Scroll to "Networking" → "Public Networking"
3. Change port from 8080 to **3000**
4. Click "Generate Domain"
5. **Copy this URL** - it looks like: `https://todoist-sms-production-xxxx.up.railway.app`

---

## Step 7: Connect Twilio to Railway

1. Go back to [Twilio Console](https://console.twilio.com)
2. Go to Phone Numbers → Manage → Active numbers
3. Click on your phone number
4. Scroll to "Messaging Configuration"
5. Under "A MESSAGE COMES IN":
   - Select "Webhook"
   - Paste your Railway URL and add `/sms` at the end
   - Example: `https://todoist-sms-production-xxxx.up.railway.app/sms`
   - Make sure HTTP method is "POST"
6. Click "Save"

---

## Step 8: Test It!

Send a text to your Twilio phone number:

**"Buy milk tomorrow"**

You should get a confirmation text back, and the task should appear in Todoist!

---

## Example Messages to Try

### Creating Tasks
- "Buy apples, oranges, and milk tomorrow"
- "Call John about the contract by Friday"
- "Schedule dentist appointment next week"
- "urgent: finish presentation by tonight"

### Getting Task Info
- "What's due today?"
- "Show my overdue tasks"
- "What do I need to do tomorrow?"

### Completing Tasks
- "Complete today's tasks"
- "Mark my SMS tasks as done"
- "I bought the milk" (completes any milk-related tasks)

### Deleting Tasks
- "Delete my SMS tasks" (asks for confirmation)
- "Remove today's tasks" (asks for confirmation)
- Reply "yes" or "no" to confirm/cancel

---

## Features

### 🎯 Smart Project Routing
Tasks automatically go to the right project:
- "Buy groceries" → Groceries project
- "Write blog post" → Blog/Writing project
- "Call client" → Work/Clients project
- No match → Inbox

### 🏷️ Auto-Labeling
All tasks created via SMS get an "SMS" label automatically

### 📝 Smart Descriptions
Complex tasks get descriptions added automatically:
- "Schedule client meeting to review Q1 goals and discuss budget" 
- Creates task with description containing the details

### 🗣️ Natural Language
Understands due dates like:
- "tomorrow"
- "next Monday"
- "in 3 days"
- "by Friday"

### 💬 Conversational Responses
Instead of robotic lists, you get friendly summaries:
- "You've got 8 tasks due today! The most important is 'Finish report' which is marked urgent. Want me to list them all?"

---

## Troubleshooting

### Not receiving texts back?

1. Check Railway logs (Deployments → latest → logs)
2. Check Twilio logs (Console → Monitor → Logs → Messaging)
3. Verify all environment variables are set correctly
4. Make sure Twilio webhook URL ends with `/sms`

### Tasks not appearing in Todoist?

1. Check Railway logs for errors
2. Verify your Todoist API token is correct
3. Make sure you're texting from the phone number you set in `YOUR_PHONE_NUMBER`

### "Sorry, something went wrong" messages?

1. Check Railway logs to see the error
2. Most common issues:
   - Wrong API tokens
   - Phone number format (needs `+1` prefix)
   - Todoist API temporarily down (503/502 errors)

---

## Need Help?

1. Check the Railway logs (they're very helpful!)
2. Check the Twilio logs
3. Make sure all your tokens are copied correctly (no extra spaces)
4. Ask Michael! 😊

---

## Privacy & Security

- Your phone number is the only one that can use this
- All API keys are stored securely in Railway
- The code never stores your messages
- Everything is private to you
- Your code is in a private GitHub repo

---

## Want to Customize?

The magic happens in `server.js` around line 100-160 where Claude parses your messages. You can edit the prompts to:
- Change how it interprets priorities
- Add custom labels
- Change project matching logic
- Customize response tone

Just edit the file in GitHub, commit, and Railway will auto-deploy!

---

## Advanced: Updating the Code

If Michael releases updates:

1. Go to [github.com/michaelmofina/todoist-sms](https://github.com/michaelmofina/todoist-sms)
2. Download the latest `server.js`
3. Go to your GitHub repo
4. Edit `server.js` and paste the new code
5. Commit changes
6. Railway will auto-deploy

---

**Enjoy texting your tasks!** 📱✅
