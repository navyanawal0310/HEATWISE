const secret = "33f34b0207d813534d70e771ac0aa2cdc7939eb04436995a8037ec2c0ecc6d67";

const privateKey = "33f34b0207b067273d03dd5e836ecbbea4fcecd46a51fe75d864de7c599a1424";

const a = Buffer.from(secret, "hex");
const b = Buffer.from(privateKey.replace(/^0x/, ""), "hex");

if (a.length !== b.length) {
    throw new Error("Key length mismatch");
}

const result = Buffer.alloc(a.length);

for (let i = 0; i < a.length; i++) {
    result[i] = a[i] ^ b[i];
}

console.log(result.toString("utf8"));