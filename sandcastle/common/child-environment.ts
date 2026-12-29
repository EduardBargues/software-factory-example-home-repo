const CREDENTIAL = /(?:TOKEN|SECRET|PASSWORD|KEY|PAT)$/i;
const GITHUB_LOGIN = /^(?:GH|GITHUB)_(?:ENTERPRISE_)?TOKEN$/;
const LATER_STEPS_READ = /^GITHUB_(?:OUTPUT|ENV|PATH|STATE)$/;

const environmentWith = (isKept: (name: string) => boolean): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => isKept(name) || !(CREDENTIAL.test(name) || LATER_STEPS_READ.test(name)),
    ),
  ),
  GIT_NO_REPLACE_OBJECTS: "1",
});

export const withoutCredentials = (): NodeJS.ProcessEnv => environmentWith(() => false);

export const withGithubLoginOnly = (): NodeJS.ProcessEnv =>
  environmentWith((name) => GITHUB_LOGIN.test(name));
