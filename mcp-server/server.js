const readline = require('node:readline');
const fs = require('node:fs');
const path = require('node:path');
const services = require('../src/services');
const dbAccess = require('../src/db');

// The lectures, read once when the server starts.
const lectures = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'lectures.json'), 'utf8')
);

// A tool result: one text part, and whether the tool failed.
function textResult(id, text, isError) {
  return {
    jsonrpc: '2.0',
    id: id,
    result: {
      content: [
        {
          type: 'text',
          text: text
        }
      ],
      isError: isError
    }
  };
}

// The tools this server offers.
const tools = [
  {
    name: 'find_lecture',
    description: ' Find information about a lecture.',
    inputSchema: {
      type: 'object',
      properties: {
        number: {
          type: 'integer',
          description: 'Lecture number, 1 to 10'
        }
      },
      required: ['number'],
    },
  },
  {
    name: 'find_topic',
    description: 'Find course lectures that contain a specific topic. Use it when asked which lecture covers a particular subject.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          description: 'Topic to search for in the course lectures'
        }
      },
      required: ['topic'],
    },
  },
  {
    name: 'list_groups',
    description: 'Lists all available study groups and their subjects.',
    inputSchema: {
      type: 'object',
      properties: {
        subject: { type: 'string', description: 'Optional subject filter' }
      }
    }
  },
  {
    name: 'create_group',
    description: 'Creates a new study group for a selected subject.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        subject: { type: 'string' },
        description: { type: 'string' }
      },
      required: ['name', 'subject', 'description']
    }
  },
  {
    name: 'join_group',
    description: 'Adds a signed-in student to an existing study group.',
    inputSchema: {
      type: 'object',
      properties: {
        group_id: { type: 'integer' }
      },
      required: ['group_id']
    }
  }
];

// Print one reply as one line of JSON on stdout.
function send(reply) {
  process.stdout.write(JSON.stringify(reply) + '\n');
}

// Decide what to answer. Return the reply, or null to answer nothing.
async function handle(msg) {

  // Initialize handshake.
  if (msg.method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        protocolVersion: msg.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: {
          name: 'study-groups-mcp',
          version: '0.1.0'
        },
      },
    };
  }

  // A notification has no id and gets no reply.
  if (msg.method === 'notifications/initialized') {
    return null;
  }

  // Return the tools offered by this server.
  if (msg.method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        tools: tools
      }
    };
  }

  // Run a tool.
  if (msg.method === 'tools/call') {
    const name = msg.params.name;
    const args = msg.params.arguments || {};

    try {
      // find_lecture tool
      if (name === 'find_lecture') {
        const lecture = lectures.find(
          (l) => l.number === args.number
        );

        if (!lecture) {
          return textResult(
            msg.id,
            'There is no lecture ' +
              args.number +
              '. The course has lectures 1 to 10.',
            true
          );
        }

        return textResult(
          msg.id,
          'Lecture ' +
            lecture.number +
            ': ' +
            lecture.title +
            '. Topics: ' +
            lecture.topics,
          false
        );
      }

      // find_topic tool
      if (name === 'find_topic') {
        const topic = args.topic.toLowerCase();

        const matches = lectures.filter(
          (l) =>
            l.title.toLowerCase().includes(topic) ||
            l.topics.toLowerCase().includes(topic)
        );

        const text = matches
          .map(
            (l) =>
              'Lecture ' +
              l.number +
              ': ' +
              l.title +
              '. Topics: ' +
              l.topics
          )
          .join('\n');

        return textResult(
          msg.id,
          text,
          false
        );
      }

      // list_groups tool (calls services.getStudyGroups)
      if (name === 'list_groups') {
        const token = process.env.MCP_AUTH_TOKEN;
        const user = await services.getUserByToken(token);
        const groups = await services.getStudyGroups(args.subject, user?.id);
        return textResult(msg.id, JSON.stringify(groups), false);
      }

      // create_group tool (calls services.addNewGroup on behalf of authenticated user)
      if (name === 'create_group') {
        const token = process.env.MCP_AUTH_TOKEN;
        const user = await services.getUserByToken(token);
        if (!user) {
          return textResult(msg.id, 'Unauthorized: invalid or missing authentication token', true);
        }
        const group = await services.addNewGroup(args.name, args.subject, args.description, user.id);
        return textResult(msg.id, JSON.stringify(group), false);
      }

      // join_group tool (calls services.joinStudyGroup on behalf of authenticated user)
      if (name === 'join_group') {
        const token = process.env.MCP_AUTH_TOKEN;
        const user = await services.getUserByToken(token);
        if (!user) {
          return textResult(msg.id, 'Unauthorized: invalid or missing authentication token', true);
        }
        const membership = await services.joinStudyGroup(args.group_id, user.id);
        return textResult(msg.id, JSON.stringify(membership), false);
      }

      // A tool we never offered.
      return {
        jsonrpc: '2.0',
        id: msg.id,
        error: {
          code: -32602,
          message: 'Unknown tool: ' + name
        }
      };
    } catch (err) {
      return textResult(msg.id, err.message, true);
    }
  }

  // Any other request we do not know.
  if (msg.id !== undefined) {
    return {
      jsonrpc: '2.0',
      id: msg.id,
      error: {
        code: -32601,
        message: 'Unknown method: ' + msg.method
      }
    };
  }

  return null;
}

const lines = readline.createInterface({
  input: process.stdin
});

async function main() {
  try {
    for await (const line of lines) {
      const reply = await handle(JSON.parse(line));
      if (reply) send(reply);
    }
  } finally {
    await dbAccess.closeDb();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
