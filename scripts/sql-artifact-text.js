// Checkout line endings are not SQL semantics; every other byte remains significant.
function sqlArtifactText(value) { return value.replace(/\r\n/g, '\n'); }
module.exports = {sqlArtifactText};
