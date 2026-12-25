import {
  bytesConcat,
  bytesFrom,
  hashTypeToBytes,
  hexFrom,
  Hex,
  Script,
  Transaction,
} from "@ckb-ccc/core";
import { readFileSync } from "fs";
import {
  DEFAULT_SCRIPT_ALWAYS_SUCCESS,
  DEFAULT_SCRIPT_CKB_JS_VM,
  Resource,
  Verifier,
} from "ckb-testtool";

const HASH = bytesFrom(
  "0x8b5f0e9c2a6f3f7f1e3b0a8c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f70",
);
const utf8 = (text: string) => new TextEncoder().encode(text);
const proofData = (label: Uint8Array | string = "original.png"): Hex =>
  hexFrom(
    bytesConcat(
      utf8("ckbproof"),
      HASH,
      typeof label === "string" ? utf8(label) : label,
    ),
  );

/** A mock chain with ckb-js-vm, an always-success lock and proof-type.bc deployed. */
function setup() {
  const resource = Resource.default();
  const tx = Transaction.default();
  const jsVm = resource.deployCell(
    hexFrom(readFileSync(DEFAULT_SCRIPT_CKB_JS_VM)),
    tx,
    false,
  );
  const lock = resource.deployCell(
    hexFrom(readFileSync(DEFAULT_SCRIPT_ALWAYS_SUCCESS)),
    tx,
    false,
  );
  const contract = resource.deployCell(
    hexFrom(readFileSync("dist/proof-type.bc")),
    tx,
    false,
  );
  // The Type Script runs ckb-js-vm; args tell it which bytecode Cell to load.
  const type = Script.from({
    codeHash: jsVm.codeHash,
    hashType: jsVm.hashType,
    args: hexFrom(
      "0x0000" +
        contract.codeHash.slice(2) +
        hexFrom(hashTypeToBytes(contract.hashType)).slice(2),
    ),
  });

  const addInput = (withType: boolean, data: Hex = "0x") => {
    const cell = resource.mockCell(lock, withType ? type : undefined, data);
    tx.inputs.push(Resource.createCellInput(cell));
  };
  const addOutput = (withType: boolean, data: Hex = "0x") => {
    tx.outputs.push(
      Resource.createCellOutput(lock, withType ? type : undefined),
    );
    tx.outputsData.push(data);
  };
  const verifier = () => Verifier.from(resource, tx);
  return { tx, addInput, addOutput, verifier };
}

describe("proof-type contract", () => {
  test("accepts a new proof", () => {
    const t = setup();
    t.addInput(false);
    t.addOutput(true, proofData());
    t.verifier().verifySuccess(true);
  });

  test("accepts two proofs in one transaction (one script group)", () => {
    const t = setup();
    t.addInput(false);
    t.addOutput(true, proofData("a.png"));
    t.addOutput(true, proofData("b.png"));
    t.verifier().verifySuccess(true);
  });

  test("accepts an empty label and a 64-byte UTF-8 label", () => {
    const t = setup();
    t.addInput(false);
    t.addOutput(true, proofData(""));
    t.addOutput(true, proofData("ảnh-".repeat(8) + "x".repeat(16))); // 64 bytes
    t.verifier().verifySuccess(true);
  });

  test("accepts destroying a proof", () => {
    const t = setup();
    t.addInput(true, proofData());
    t.addOutput(false);
    t.verifier().verifySuccess(true);
  });

  test("rejects data shorter than marker + hash with code 10", () => {
    const t = setup();
    t.addInput(false);
    t.addOutput(true, hexFrom(utf8("ckbproof")));
    t.verifier().verifyFailure(10, true);
  });

  test("rejects a wrong marker with code 11", () => {
    const t = setup();
    t.addInput(false);
    t.addOutput(true, hexFrom(bytesConcat(utf8("notproof"), HASH)));
    t.verifier().verifyFailure(11, true);
  });

  test("rejects a 65-byte label with code 12", () => {
    const t = setup();
    t.addInput(false);
    t.addOutput(true, proofData("x".repeat(65)));
    t.verifier().verifyFailure(12, true);
  });

  test("rejects a label that is not UTF-8 with code 13", () => {
    const t = setup();
    t.addInput(false);
    t.addOutput(true, proofData(new Uint8Array([0x66, 0xc3, 0x28])));
    t.verifier().verifyFailure(13, true);
  });

  test("rejects modifying a proof with code 14", () => {
    const t = setup();
    t.addInput(true, proofData("original.png"));
    t.addOutput(true, proofData("renamed.png"));
    t.verifier().verifyFailure(14, true);
  });

  test("checks every output in the group, not only the first", () => {
    const t = setup();
    t.addInput(false);
    t.addOutput(true, proofData("good.png"));
    t.addOutput(true, proofData("x".repeat(65)));
    t.verifier().verifyFailure(12, true);
  });
});
