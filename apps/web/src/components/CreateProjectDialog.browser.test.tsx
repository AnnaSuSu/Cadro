import { EnvironmentId } from "@cadro/contracts";
import { Exit } from "effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";

import { render } from "../../test/render";
import { CreateProjectDialogHost, openCreateProjectDialog } from "./CreateProjectDialog";

const LOCAL_ENV_ID = EnvironmentId.make("local-env");

const createNewProject = vi.hoisted(() =>
  vi.fn<
    (input: {
      environmentId: EnvironmentId;
      name: string;
      publishTo: null;
      projectIcon?: unknown;
    }) => Promise<boolean>
  >(async () => true),
);
const handleNewThread = vi.hoisted(() => vi.fn(async () => undefined));
const atomCommands = vi.hoisted(() => ({
  create: vi.fn<(arg: unknown) => Promise<Exit.Exit<undefined>>>(async () =>
    Exit.succeed(undefined),
  ),
  update: vi.fn<(arg: unknown) => Promise<Exit.Exit<undefined>>>(async () =>
    Exit.succeed(undefined),
  ),
}));

vi.mock("../state/environments", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../state/environments")>()),
  usePrimaryEnvironmentId: () => LOCAL_ENV_ID,
  useEnvironments: () => ({
    environments: [
      {
        environmentId: LOCAL_ENV_ID,
        label: "MacBook Pro",
        entry: { target: { _tag: "PrimaryConnectionTarget" } },
        connection: { phase: "connected" },
        serverConfig: {
          environment: { platform: { os: "darwin" } },
          settings: { addProjectBaseDirectory: "/Users/dev" },
        },
      },
    ],
  }),
}));

vi.mock("../state/entities", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../state/entities")>()),
  useProjects: () => [],
}));

vi.mock("../state/filesystem", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../state/filesystem")>()),
  useFilesystemReadAccess: () => ({ canReadFiles: true }),
}));

vi.mock("../state/query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../state/query")>()),
  useEnvironmentQuery: () => ({
    data: {
      parentPath: "/Users/dev",
      entries: [
        { name: "alpha", fullPath: "/Users/dev/alpha" },
        { name: "beta", fullPath: "/Users/dev/beta" },
      ],
    },
  }),
}));

vi.mock("../state/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../state/session")>()),
  readEnvironmentScope: () => true,
}));

vi.mock("../hooks/useHandleNewThread", () => ({
  useNewThreadHandler: () => handleNewThread,
}));

vi.mock("../hooks/useNewProject", () => ({
  useNewProject: () => createNewProject,
}));

vi.mock("../state/use-atom-command", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../state/use-atom-command")>()),
  useAtomCommand: (cmd: { readonly key?: string }) =>
    cmd.key === "update" ? atomCommands.update : atomCommands.create,
}));

vi.mock("../state/projects", () => ({
  projectEnvironment: {
    create: { key: "create" },
    update: { key: "update" },
  },
}));

function resetMocks() {
  createNewProject.mockClear();
  handleNewThread.mockClear();
  atomCommands.create.mockClear();
  atomCommands.update.mockClear();
}

it("opens via openCreateProjectDialog and creates a named project when no folder is added", async () => {
  resetMocks();
  await using _screen = await render(<CreateProjectDialogHost />);
  openCreateProjectDialog();

  await expect.element(page.getByRole("heading", { name: "Create project" })).toBeVisible();
  const submitButton = page.getByRole("button", { name: "Create project" });
  await expect.element(submitButton).toBeDisabled();

  await userEvent.type(page.getByLabelText("Project name"), "my-service");
  await expect.element(submitButton).toBeEnabled();
  await userEvent.click(submitButton);

  expect(createNewProject).toHaveBeenCalledWith({
    environmentId: LOCAL_ENV_ID,
    name: "my-service",
    publishTo: null,
    projectIcon: null,
  });
});

it("adds multiple folders via the inline folder picker, auto-fills name, and submits trackedFolders", async () => {
  resetMocks();
  await using _screen = await render(<CreateProjectDialogHost />);
  openCreateProjectDialog();

  await userEvent.click(page.getByRole("button", { name: "Add" }));
  const pathInput = page.getByLabelText("Folder path");
  await expect.element(pathInput).toBeVisible();

  await userEvent.clear(pathInput);
  await userEvent.type(pathInput, "/Users/dev/alpha");
  await userEvent.keyboard("{Enter}");

  await expect.element(page.getByLabelText("Project name")).toHaveValue("alpha");
  await expect.element(page.getByText("/Users/dev/alpha")).toBeVisible();

  await userEvent.click(page.getByRole("button", { name: "Add" }));
  const secondPathInput = page.getByLabelText("Folder path");
  await userEvent.clear(secondPathInput);
  await userEvent.type(secondPathInput, "/Users/dev/beta");
  await userEvent.keyboard("{Enter}");

  await expect.element(page.getByText("/Users/dev/beta")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Create project" }));

  expect(atomCommands.create).toHaveBeenCalledOnce();
  expect(atomCommands.create.mock.calls[0]?.[0]).toMatchObject({
    environmentId: LOCAL_ENV_ID,
    input: {
      title: "alpha",
      workspaceRoot: "/Users/dev/alpha",
      trackedFolders: [{ name: "beta", path: "/Users/dev/beta" }],
    },
  });
  expect(handleNewThread).toHaveBeenCalledOnce();
});
