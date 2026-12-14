import test from "node:test";
import assert from "node:assert/strict";
import { validateLocalSeedUri, seedId } from "../scripts/localSeed.js";

test("local seed accepts only explicitly named local development databases", () => {
  assert.equal(validateLocalSeedUri("mongodb://127.0.0.1:27151/sello_test?replicaSet=partner-qa", "development"), "sello_test");
  assert.equal(validateLocalSeedUri("mongodb://localhost:27017/sello_dev", "test"), "sello_dev");
  for (const uri of [undefined, "mongodb://127.0.0.1/production", "mongodb://example.com/sello_test", "mongodb+srv://localhost/sello_test", "mongodb://127.0.0.1,example.com/sello_test", "mongodb://127.0.0.1/", "mongodb://127.0.0.1/sello_test/other"]) {
    assert.throws(() => validateLocalSeedUri(uri, "development"));
  }
  assert.throws(() => validateLocalSeedUri("mongodb://localhost/sello_test", "production"));
  const previous = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    assert.throws(() => validateLocalSeedUri("mongodb://localhost/sello_test", "development"));
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});
test("local seed IDs are repeatable and isolated by fixture key", () => {
  assert.equal(String(seedId("user:admin")), String(seedId("user:admin")));
  assert.notEqual(String(seedId("user:admin")), String(seedId("user:customer")));
});
