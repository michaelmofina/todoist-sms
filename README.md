# Todoist SMS

Text your tasks to a phone number and they'll automatically appear in Todoist with smart AI-powered features.

Created by Michael Mofina at Doist.

## Features

-   📱 **Text to create tasks**: Natural language processing
-   🎯 **Smart project routing**: Tasks automatically go to the right project
-   ✅ **Complete tasks via text**: Mark tasks as done
-   🗑️ **Delete with confirmation**: Safety checks for deletions
-   📋 **Conversational summaries**: Get friendly task summaries
-   🤖 **AI-powered**: Uses Claude for understanding your requests

## Quick Start

See [setup-guide.md](https://github.com/michaelmofina/todoist-sms/blob/main/setup-guide.md) for detailed setup instructions.

## Example Messages

**Create tasks:**

-   "Buy milk, eggs, and bread tomorrow"
-   "Call John about the contract by Friday"
-   "urgent: finish presentation tonight"

**Get task info:**

-   "What's due today?"
-   "Show my overdue tasks"

**Complete tasks:**

-   "Complete today's tasks"
-   "I bought the milk"

**Delete tasks:**

-   "Delete my SMS tasks" (requires confirmation)

## Tech Stack

-   **Node.js + Express**: Server
-   **Twilio**: SMS handling
-   **Anthropic Claude**: Natural language understanding
-   **Todoist API**: Task management
-   **Railway**: Hosting

## Cost

~$6-17/month for Twilio, Anthropic API, and Railway hosting.

## Privacy

-   Only your phone number can access your tasks
-   No data is stored or logged
-   All API keys are encrypted
-   Private GitHub repo

## Setup

1. Get API tokens (Todoist, Anthropic, Twilio)
2. Deploy to Railway
3. Configure Twilio webhook
4. Text your new number!

See [setup-guide.md](https://github.com/michaelmofina/todoist-sms/blob/main/setup-guide.md) for step-by-step instructions.
