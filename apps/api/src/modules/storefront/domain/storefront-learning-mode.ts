export function isStorefrontLearningMode(input: {
  nodeEnv?: string;
  configured?: string;
  paymentDriver?: string;
}) {
  const nodeEnv = input.nodeEnv ?? 'development';
  return (
    nodeEnv !== 'production' &&
    nodeEnv !== 'test' &&
    (input.paymentDriver ?? 'mock').trim().toLowerCase() === 'mock' &&
    input.configured?.trim().toLowerCase() !== 'false'
  );
}
