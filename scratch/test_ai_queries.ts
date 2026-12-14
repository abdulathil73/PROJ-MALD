import { queryAI } from "../server/ai.js";

async function runTest() {
  console.log("Testing Product Query ('Saffron'):");
  const res1 = await queryAI("Saffron");
  console.log(res1.responseText.slice(-250));

  console.log("\nTesting Sales Query ('Sales Summary'):");
  const res2 = await queryAI("Sales Summary");
  console.log(res2.responseText.slice(-250));
}

runTest().catch(console.error);
