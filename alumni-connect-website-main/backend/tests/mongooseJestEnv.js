const { TestEnvironment } = require('jest-environment-node');

/**
 * Aligns Jest's VM realm typed arrays with host Node built-ins so bson@7 / mongodb@7
 * Buffer-to-Uint8Array checks and handshake serialization work accurately in tests.
 */
class MongooseTestEnvironment extends TestEnvironment {
  async setup() {
    await super.setup();
    this.global.Uint8Array = Uint8Array;
    this.global.ArrayBuffer = ArrayBuffer;
    this.global.Buffer = Buffer;
    this.global.Map = Map;
    this.global.Set = Set;
  }
}

module.exports = MongooseTestEnvironment;
