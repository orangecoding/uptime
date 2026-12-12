// Shared JSON Schemas of the API.

export const errorSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['error'],
  properties: {
    error: {
      type: 'object',
      additionalProperties: false,
      required: ['code', 'message'],
      properties: {
        code: { type: 'string' },
        message: { type: 'string' },
        until: { type: 'integer' },
        attemptsLeft: { type: 'integer' },
      },
    },
  },
};

export const idParams = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  // The upper bound is Postgres' INTEGER; a bigger id would be a 500 from the database.
  properties: { id: { type: 'integer', minimum: 1, maximum: 2147483647 } },
};

const status = { enum: ['up', 'down', 'pending'] };

const beatSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['status', 'time', 'pingMs', 'msg'],
  properties: {
    status,
    time: { type: 'integer' },
    pingMs: { type: ['integer', 'null'] },
    msg: { type: 'string' },
  },
};

export const monitorBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'type', 'target', 'intervalS', 'retryIntervalS', 'maxRetries', 'timeoutS'],
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 100 },
    type: { enum: ['http', 'tcp', 'ping'] },
    target: { type: 'string', minLength: 1, maxLength: 2048 },
    port: { type: ['integer', 'null'], minimum: 1, maximum: 65535 },
    // Kuma's limits: no check more often than every 20 s.
    intervalS: { type: 'integer', minimum: 20, maximum: 86400 },
    retryIntervalS: { type: 'integer', minimum: 20, maximum: 86400 },
    maxRetries: { type: 'integer', minimum: 0, maximum: 20 },
    timeoutS: { type: 'integer', minimum: 1, maximum: 120 },
    acceptedStatus: { type: 'string', maxLength: 200 },
  },
};

export const monitorSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'name',
    'type',
    'target',
    'port',
    'intervalS',
    'retryIntervalS',
    'maxRetries',
    'timeoutS',
    'acceptedStatus',
    'active',
    'retries',
    'status',
    'uptime24h',
    'avgPingMs24h',
    'beats',
  ],
  properties: {
    id: { type: 'integer' },
    name: { type: 'string' },
    type: { enum: ['http', 'tcp', 'ping'] },
    target: { type: 'string' },
    port: { type: ['integer', 'null'] },
    intervalS: { type: 'integer' },
    retryIntervalS: { type: 'integer' },
    maxRetries: { type: 'integer' },
    timeoutS: { type: 'integer' },
    acceptedStatus: { type: 'string' },
    active: { type: 'boolean' },
    retries: { type: 'integer' },
    status: { anyOf: [status, { type: 'null' }] },
    uptime24h: { type: ['number', 'null'] },
    avgPingMs24h: { type: ['integer', 'null'] },
    beats: { type: 'array', items: beatSchema },
  },
};

export const eventsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['events'],
  properties: { events: { type: 'array', items: beatSchema } },
};
