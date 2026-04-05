function makeResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return body;
    },
    async json() {
      return JSON.parse(body || "{}");
    }
  };
}

export function createFetchStub({
  status = 204,
  body = "",
  error = null
} = {}) {
  const calls = [];

  async function fetch(input, init = {}) {
    calls.push({
      input: String(input),
      init: {
        ...init,
        body: init.body
      }
    });

    if (error) {
      throw error;
    }

    return makeResponse(status, body);
  }

  return {
    calls,
    fetch
  };
}
