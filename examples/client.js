// Example FlagForge client implementation (functional style)
//
// Each environment has two API keys:
// - client key (ff_…): read and evaluate flags
// - secret key (ffs_…): everything the client key can do, plus create/update/delete flags

/**
 * Create request headers for API calls
 */
function createHeaders(apiKey) {
  return {
    'Authorization': `Bearer ${apiKey}`,
    'Content-Type': 'application/json'
  };
}

/**
 * Evaluate a flag for a given context.
 * Returns the full response ({ key, value, enabled, metadata }) or null on error.
 */
async function evaluate(apiUrl, apiKey, flagKey, context = {}) {
  try {
    const response = await fetch(`${apiUrl}/api/evaluate/${flagKey}`, {
      method: 'POST',
      headers: createHeaders(apiKey),
      body: JSON.stringify(context)
    });

    if (!response.ok) {
      console.error(`Failed to evaluate flag ${flagKey}:`, response.statusText);
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error(`Error evaluating flag ${flagKey}:`, error);
    return null;
  }
}

/**
 * Check if a feature flag is on for a given context (works for every flag type)
 */
async function isEnabled(apiUrl, apiKey, flagKey, context = {}) {
  const result = await evaluate(apiUrl, apiKey, flagKey, context);
  return result ? result.enabled : false;
}

/**
 * Get the resolved, typed value of a flag (boolean, number or string).
 * Returns `fallback` if the flag can't be evaluated.
 */
async function getValue(apiUrl, apiKey, flagKey, context = {}, fallback = null) {
  const result = await evaluate(apiUrl, apiKey, flagKey, context);
  return result ? result.value : fallback;
}

/**
 * Evaluate multiple flags at once.
 * Returns an object mapping each key to its typed value (missing flags → false).
 */
async function evaluateMany(apiUrl, apiKey, flagKeys, context = {}) {
  try {
    const response = await fetch(`${apiUrl}/api/evaluate`, {
      method: 'POST',
      headers: createHeaders(apiKey),
      body: JSON.stringify({ flags: flagKeys, context })
    });

    if (!response.ok) {
      console.error('Failed to evaluate flags:', response.statusText);
      return {};
    }

    return await response.json();
  } catch (error) {
    console.error('Error evaluating flags:', error);
    return {};
  }
}

/**
 * Create a new feature flag (requires the secret key).
 * New flags always start disabled: enable them with updateFlag.
 */
async function createFlag(apiUrl, apiKey, flagData) {
  try {
    const response = await fetch(`${apiUrl}/api/flags`, {
      method: 'POST',
      headers: createHeaders(apiKey),
      body: JSON.stringify(flagData)
    });

    if (!response.ok) {
      throw new Error(`Failed to create flag: ${response.statusText}`);
    }

    return await response.json();
  } catch (error) {
    console.error('Error creating flag:', error);
    throw error;
  }
}

/**
 * Update an existing flag (requires the secret key)
 */
async function updateFlag(apiUrl, apiKey, flagKey, updates) {
  try {
    const response = await fetch(`${apiUrl}/api/flags/${flagKey}`, {
      method: 'PATCH',
      headers: createHeaders(apiKey),
      body: JSON.stringify(updates)
    });

    if (!response.ok) {
      throw new Error(`Failed to update flag: ${response.statusText}`);
    }

    return await response.json();
  } catch (error) {
    console.error('Error updating flag:', error);
    throw error;
  }
}

/**
 * Get a specific flag by key
 */
async function getFlag(apiUrl, apiKey, flagKey) {
  try {
    const response = await fetch(`${apiUrl}/api/flags/${flagKey}`, {
      headers: createHeaders(apiKey)
    });

    if (!response.ok) {
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error('Error getting flag:', error);
    return null;
  }
}

/**
 * Get all flags for the current environment
 */
async function getAllFlags(apiUrl, apiKey) {
  try {
    const response = await fetch(`${apiUrl}/api/flags`, {
      headers: createHeaders(apiKey)
    });

    if (!response.ok) {
      throw new Error(`Failed to get flags: ${response.statusText}`);
    }

    return await response.json();
  } catch (error) {
    console.error('Error getting flags:', error);
    return [];
  }
}

// Usage example
async function main() {
  const apiUrl = 'http://localhost:3000';
  const clientKey = 'ff_xxxxxxxxxxxxxxxxxx';  // Replace with your client key (read/evaluate)
  const secretKey = 'ffs_xxxxxxxxxxxxxxxxxx'; // Replace with your secret key (writes) — backend only

  // Create a new flag (starts disabled)
  const flag = await createFlag(apiUrl, secretKey, {
    key: 'new-feature',
    name: 'New Feature',
    description: 'Our awesome new feature'
  });
  console.log('Created flag:', flag);

  // Enable it
  await updateFlag(apiUrl, secretKey, 'new-feature', { enabled: true });

  // Check if feature is enabled for a user
  const enabled = await isEnabled(apiUrl, clientKey, 'new-feature', {
    userId: 'user-123',
    attributes: {
      plan: 'premium',
      region: 'us-west'
    }
  });
  console.log('Is enabled:', enabled);

  // number/string flags: read the typed value (created with its type in the web UI)
  const maxItems = await getValue(apiUrl, clientKey, 'cart-max-items', { userId: 'user-123' }, 10);
  console.log('Cart max items:', maxItems);

  // Evaluate multiple flags at once
  const results = await evaluateMany(
    apiUrl,
    clientKey,
    ['new-feature', 'beta-feature', 'experimental'],
    {
      userId: 'user-123',
      attributes: { plan: 'premium' }
    }
  );
  console.log('Batch results:', results);

  // Update a flag (enable percentage rollout)
  await updateFlag(apiUrl, secretKey, 'new-feature', {
    rollout: { percentage: 50 }
  });
  console.log('Updated flag with 50% rollout');

  // Get all flags
  const allFlags = await getAllFlags(apiUrl, clientKey);
  console.log('All flags:', allFlags);
}

// Uncomment to run
// main().catch(console.error);

// Export functions
export {
  createHeaders,
  evaluate,
  isEnabled,
  getValue,
  evaluateMany,
  createFlag,
  updateFlag,
  getFlag,
  getAllFlags
};
