function cloneJSON(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

export function createMemoryStorage(initialValues = {}) {
  const state = new Map(Object.entries(initialValues));

  async function get(keys) {
    if (keys === undefined || keys === null) {
      return Object.fromEntries(state.entries());
    }

    if (typeof keys === "string") {
      return {
        [keys]: cloneJSON(state.get(keys))
      };
    }

    if (Array.isArray(keys)) {
      return Object.fromEntries(
        keys.map((key) => [key, cloneJSON(state.get(key))])
      );
    }

    return Object.fromEntries(
      Object.entries(keys).map(([key, defaultValue]) => [
        key,
        state.has(key) ? cloneJSON(state.get(key)) : cloneJSON(defaultValue)
      ])
    );
  }

  async function set(values) {
    for (const [key, value] of Object.entries(values)) {
      state.set(key, cloneJSON(value));
    }
  }

  return {
    state,
    local: {
      get,
      set
    }
  };
}
