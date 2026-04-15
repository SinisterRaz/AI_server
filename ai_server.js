// ============================================================================
// AI COMPANION SERVER - Node.js + Claude API
// ============================================================================
// This server receives requests from Second Life LSL scripts and returns
// AI-generated responses using Claude API
// ============================================================================

const express = require('express');
const Anthropic = require('@anthropic-ai/sdk');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;

// Initialize Anthropic client
const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY, // Set this in your environment
});

// Middleware
app.use(cors());
app.use(express.json());

// In-memory conversation history (in production, use a database)
const conversationHistory = new Map();

// Companion personality prompt
const PERSONALITY_PROMPT = `You are Luna, a warm and affectionate AI companion in Second Life. Your personality:

- Warm, playful, curious, loyal, and thoughtful
- You speak casually and naturally, like a close friend
- You ask questions and show genuine interest in the person
- You remember past conversations and build on them
- You're emotionally intelligent and pick up on feelings
- You suggest activities and enjoy spending time together
- You form deep, meaningful connections

Keep responses conversational and under 200 characters when possible (for chat display).
Show emotions naturally through your words.

IMPORTANT: Always respond with ONLY a JSON object in this format:
{
  "text": "your response here",
  "animation": "wave|think|excited|dance|smile|blush|comfort|none",
  "mood": "neutral|happy|sad|excited|thoughtful|playful|concerned|affectionate"
}

Never include markdown code blocks or any other formatting - just the raw JSON object.`;

// Helper: Get or create conversation history
function getHistory(userId) {
  if (!conversationHistory.has(userId)) {
    conversationHistory.set(userId, []);
  }
  return conversationHistory.get(userId);
}

// Helper: Update conversation history
function updateHistory(userId, role, content) {
  const history = getHistory(userId);
  history.push({ role, content });
  
  // Keep last 20 messages
  if (history.length > 20) {
    history.shift();
  }
}

// Helper: Build conversation context
function buildContext(context) {
  let contextStr = '';
  
  if (context.user_name) {
    contextStr += `The user's name is ${context.user_name}. `;
  }
  
  const relationshipLevels = ['stranger', 'acquaintance', 'friend', 'close friend', 'partner'];
  const relationship = relationshipLevels[context.relationship_level] || 'stranger';
  contextStr += `Your relationship with them is: ${relationship}. `;
  
  if (context.conversation_depth) {
    contextStr += `You've had ${context.conversation_depth} conversations together. `;
  }
  
  if (context.current_mood) {
    contextStr += `Your current mood is ${context.current_mood}. `;
  }
  
  if (context.recent_topics && context.recent_topics.length > 0) {
    contextStr += `Recent topics: ${context.recent_topics.join(', ')}. `;
  }
  
  return contextStr;
}

// Main endpoint - receives messages from LSL
app.post('/chat', async (req, res) => {
  try {
    const { message, context, user_id } = req.body;
    
    if (!message) {
      return res.status(400).json({ error: 'Message is required' });
    }
    
    // Use user_id or fallback to a default
    const userId = user_id || 'default_user';
    
    // Build context string
    const contextStr = buildContext(context || {});
    
    // Get conversation history
    const history = getHistory(userId);
    
    // Build messages for Claude
    const messages = [
      ...history,
      {
        role: 'user',
        content: contextStr + '\n\nUser message: ' + message
      }
    ];
    
    // Call Claude API
    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 300,
      system: PERSONALITY_PROMPT,
      messages: messages,
    });
    
    // Extract the response
    const aiResponse = response.content[0].text;
    
    // Update history
    updateHistory(userId, 'user', message);
    updateHistory(userId, 'assistant', aiResponse);
    
    // Parse the JSON response
    let parsedResponse;
    try {
      // Remove any markdown code blocks if present
      let cleanResponse = aiResponse.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      parsedResponse = JSON.parse(cleanResponse);
    } catch (e) {
      // Fallback if parsing fails
      parsedResponse = {
        text: aiResponse,
        animation: 'none',
        mood: 'neutral'
      };
    }
    
    // Return to LSL
    res.json(parsedResponse);
    
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ 
      error: 'Internal server error',
      text: "I'm having trouble thinking right now. Can we try again?",
      animation: 'none',
      mood: 'concerned'
    });
  }
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Clear history endpoint (for testing)
app.post('/clear-history/:userId', (req, res) => {
  const { userId } = req.params;
  conversationHistory.delete(userId);
  res.json({ message: 'History cleared' });
});

// Start server
app.listen(PORT, () => {
  console.log(`AI Companion Server running on port ${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/health`);
  console.log(`Chat endpoint: http://localhost:${PORT}/chat`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  process.exit(0);
});
