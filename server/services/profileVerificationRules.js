const transitions = {
  pending: ["approved", "rejected"],
  approved: ["suspended", "revoked"],
  suspended: ["approved", "revoked"],
};

export const canReviewProfileVerification = (from, to) =>
  typeof from === "string" && Object.hasOwn(transitions, from) && transitions[from].includes(to);

export const getIdentityImageType = (bytes) => {
  if (!Buffer.isBuffer(bytes)) return null;
  if (bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) &&
      bytes.length >= 45 && bytes.toString("ascii", 12, 16) === "IHDR" &&
      bytes.toString("ascii", bytes.length - 8, bytes.length - 4) === "IEND") return "image/png";
  if (bytes.length > 4 && bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex")) &&
      bytes.subarray(-2).equals(Buffer.from("ffd9", "hex"))) return "image/jpeg";
  return null;
};
