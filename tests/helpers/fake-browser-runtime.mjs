import { createMemoryStorage } from "./fake-storage.mjs";

export function createBrowserRuntimeStub({
  initialStorage = {},
  onSendMessage = null,
  onSendNativeMessage = null,
  tabsApi = null
} = {}) {
  const storage = createMemoryStorage(initialStorage);
  const sentMessages = [];
  const sentNativeMessages = [];
  let messageListener = null;

  async function dispatchToListener(message, sender = {}) {
    if (!messageListener) {
      return undefined;
    }

    return new Promise((resolve, reject) => {
      try {
        const maybeAsync = messageListener(message, sender, (response) => {
          resolve(response);
        });

        if (maybeAsync !== true) {
          resolve(maybeAsync);
        }
      } catch (error) {
        reject(error);
      }
    });
  }

  const runtime = {
    async sendMessage(message) {
      sentMessages.push(message);

      if (onSendMessage) {
        return onSendMessage(message);
      }

      return dispatchToListener(message);
    },
    async sendNativeMessage(firstArg, secondArg) {
      const application = secondArg === undefined ? null : firstArg;
      const message = secondArg === undefined ? firstArg : secondArg;
      sentNativeMessages.push({
        application,
        message
      });

      if (onSendNativeMessage) {
        return onSendNativeMessage(application, message);
      }

      return undefined;
    },
    onMessage: {
      addListener(listener) {
        messageListener = listener;
      },
      removeListener(listener) {
        if (messageListener === listener) {
          messageListener = null;
        }
      }
    }
  };

  const browser = {
    runtime,
    storage
  };

  if (tabsApi) {
    browser.tabs = tabsApi;
  }

  return {
    browser,
    dispatchToListener,
    getMessageListener() {
      return messageListener;
    },
    sentMessages,
    sentNativeMessages,
    storage
  };
}
