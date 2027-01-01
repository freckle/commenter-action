/* eslint-disable @typescript-eslint/no-explicit-any */

import {describe, expect, it, vi} from 'vitest'
import * as core from '@actions/core'
import * as github from '@actions/github'
import * as fs from 'fs'

import {run} from './commenter.js'

vi.mock('@actions/core')
vi.mock('@actions/github')

const gh = github.getOctokit('_')
const createCommentMock = vi.spyOn(gh.rest.issues, 'createComment')
const reposMock = vi.spyOn(gh.rest.repos, 'getContent')
const paginateMock = vi.spyOn(gh, 'paginate')
const getPullMock = vi.spyOn(gh.rest.pulls, 'get')

const yamlFixtures = [
  'only_pdfs.yml',
  'patch_contains.yml',
  'author.yml',
  'labels.yml',
  'all_conditions.yml',
  'body_file.yml'
].reduce(
  (acc, x) => {
    acc[x] = fs.readFileSync(`src/fixtures/${x}`).toString()
    return acc
  },
  {} as Record<string, string>
)

describe(run.name, () => {
  it('adds comments to PRs that match our glob patterns', async () => {
    usingConfigYaml('only_pdfs.yml')
    mockGitHubResponseChangedFiles('foo.pdf')
    mockGitHubResponsePrGet()

    await run()

    expect(createCommentMock).toHaveBeenCalledTimes(1)
    expect(createCommentMock).toHaveBeenCalledWith({
      owner: 'monalisa',
      repo: 'helloworld',
      issue_number: 123,
      body: 'The comment body\n'
    })
  })

  it('does not comment on PRs that do not match our glob patterns', async () => {
    usingConfigYaml('only_pdfs.yml')
    mockGitHubResponseChangedFiles('foo.txt')
    mockGitHubResponsePrGet()

    await run()

    expect(createCommentMock).toHaveBeenCalledTimes(0)
  })

  it('adds comments to PRs that match our glob patterns and patch contents', async () => {
    usingConfigYaml('patch_contains.yml')
    mockGitHubResponseChangedFiles(['script_using_truncate.sql', patchContaining('TRUNCATE')])
    mockGitHubResponsePrGet()

    await run()

    expect(createCommentMock).toHaveBeenCalledTimes(1)
    expect(createCommentMock).toHaveBeenCalledWith({
      owner: 'monalisa',
      repo: 'helloworld',
      issue_number: 123,
      body: 'Looks like you changed a TRUNCATE line...\n'
    })
  })

  it('does not comment on PRs that match our glob patterns but not patch contents', async () => {
    usingConfigYaml('patch_contains.yml')
    mockGitHubResponseChangedFiles(['script_not_using_truncate.sql', patchContaining('SELECT')])
    mockGitHubResponsePrGet()

    await run()

    expect(createCommentMock).toHaveBeenCalledTimes(0)
  })

  it('does not comment on PRs that match patch contents but not our glob patterns', async () => {
    usingConfigYaml('patch_contains.yml')
    mockGitHubResponseChangedFiles(['sql_commands.txt', patchContaining('TRUNCATE')])
    mockGitHubResponsePrGet()

    await run()

    expect(createCommentMock).toHaveBeenCalledTimes(0)
  })

  it('adds comments to PRs that match glob patterns and author', async () => {
    usingConfigYaml('author.yml')
    mockGitHubResponseChangedFiles('foo.sql')
    mockGitHubResponsePrGet({author: 'bot'})

    await run()

    expect(createCommentMock).toHaveBeenCalledTimes(1)
    expect(createCommentMock).toHaveBeenCalledWith({
      owner: 'monalisa',
      repo: 'helloworld',
      issue_number: 123,
      body: 'This change requires human review\n'
    })
  })

  it('does not comment on PRs that match glob patterns from different author', async () => {
    usingConfigYaml('author.yml')
    mockGitHubResponseChangedFiles('foo.sql')
    mockGitHubResponsePrGet({author: 'different-author'})

    await run()

    expect(createCommentMock).toHaveBeenCalledTimes(0)
  })

  it('does not comment on PRs that match the author but not glob patterns', async () => {
    usingConfigYaml('author.yml')
    mockGitHubResponseChangedFiles('foo.txt')
    mockGitHubResponsePrGet({author: 'bot'})

    await run()

    expect(createCommentMock).toHaveBeenCalledTimes(0)
  })

  it('adds comments to PRs that match glob patterns and labels', async () => {
    usingConfigYaml('labels.yml')
    mockGitHubResponseChangedFiles('foo.js')
    mockGitHubResponsePrGet({labels: ['JavaScript', 'React']})

    await run()

    expect(createCommentMock).toHaveBeenCalledTimes(1)
    expect(createCommentMock).toHaveBeenCalledWith({
      owner: 'monalisa',
      repo: 'helloworld',
      issue_number: 123,
      body: 'Remember to update your mocks!\n'
    })
  })

  it('does not comment on PRs that match glob patterns but lack labels', async () => {
    usingConfigYaml('labels.yml')
    mockGitHubResponseChangedFiles('foo.js')
    mockGitHubResponsePrGet({labels: []})

    await run()

    expect(createCommentMock).toHaveBeenCalledTimes(0)
  })

  it('does not comment on PRs that are labeled without matching glob patterns', async () => {
    usingConfigYaml('labels.yml')
    mockGitHubResponseChangedFiles('foo.txt')
    mockGitHubResponsePrGet({labels: ['Frontend']})

    await run()

    expect(createCommentMock).toHaveBeenCalledTimes(0)
  })

  it('adds comments to PRs that match all conditions', async () => {
    usingConfigYaml('all_conditions.yml')
    mockGitHubResponseChangedFiles('foo.sql')
    mockGitHubResponsePrGet({author: 'bot', labels: ['Database']})

    await run()

    expect(createCommentMock).toHaveBeenCalledTimes(1)
    expect(createCommentMock).toHaveBeenCalledWith({
      owner: 'monalisa',
      repo: 'helloworld',
      issue_number: 123,
      body: 'This change requires human review\n'
    })
  })

  it('adds comments from file contents', async () => {
    usingConfigYaml('body_file.yml')
    mockGitHubResponseGetContentOnce('Some content\n')
    mockGitHubResponseChangedFiles('Prelude.hs')

    await run()

    expect(createCommentMock).toHaveBeenCalledTimes(1)
    expect(createCommentMock).toHaveBeenCalledWith({
      owner: 'monalisa',
      repo: 'helloworld',
      issue_number: 123,
      body: 'Some content\n'
    })
  })

  it('matches YAML front matter and posts only the Markdown, once', async () => {
    vi.mocked(core.getInput).mockImplementation(name =>
      name === 'body-file-prefix' ? '.github/commenter/' : '_'
    )
    mockGitHubResponseGetContentOnce('Frontend:\nLater:\n')
    mockGitHubResponseGetContentOnce(
      '---\nwhere:\n  path:\n    matches: "frontend/**/*"\n---\n\nHello\n\n---\nMore\n'
    )
    mockGitHubResponseChangedFiles('frontend/app.ts')
    mockGitHubResponsePrGet()

    await run()

    expect(reposMock).toHaveBeenCalledTimes(2)
    expect(reposMock).toHaveBeenLastCalledWith(
      expect.objectContaining({path: '.github/commenter/Frontend.md'})
    )
    expect(createCommentMock).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({body: 'Hello\n\n---\nMore\n'})
    )
  })

  it('continues after a front matter mismatch and honors custom file paths', async () => {
    vi.mocked(core.getInput).mockReturnValue('comments/')
    mockGitHubResponseGetContentOnce(
      'First:\n  body-file: docs/first.md\nSecond:\n  body-file-name: next.md\n'
    )
    mockGitHubResponseGetContentOnce(
      '---\nwhere:\n  path: {matches: "*.ts"}\n  labels: {any: [review]}\n---\nFirst'
    )
    mockGitHubResponseGetContentOnce(
      '---\r\nwhere:\r\n  path: {matches: "*.ts"}\r\n---\r\n    code\r\n'
    )
    mockGitHubResponseChangedFiles('app.ts')
    mockGitHubResponsePrGet({labels: []})

    await run()

    expect(reposMock).toHaveBeenNthCalledWith(2, expect.objectContaining({path: 'docs/first.md'}))
    expect(reposMock).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({path: 'comments/next.md'})
    )
    expect(createCommentMock).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({body: '    code\r\n'})
    )
  })

  it('does not fetch body files for nonmatching rules in the main configuration', async () => {
    usingConfigYaml('body_file.yml')
    mockGitHubResponseChangedFiles('app.ts')
    mockGitHubResponsePrGet()

    await run()

    expect(reposMock).toHaveBeenCalledTimes(1)
    expect(createCommentMock).not.toHaveBeenCalled()
    expect(core.setFailed).not.toHaveBeenCalled()
  })

  it.each([
    'No header',
    '---\nwhere: {}\n',
    '---\ntitle: Hello\n---\nBody',
    '---\nwhere: [\n---\nBody'
  ])('fails with the file name for missing or invalid front matter: %s', async content => {
    mockGitHubResponseGetContentOnce('Frontend: {}')
    mockGitHubResponseGetContentOnce(content)
    mockGitHubResponseChangedFiles('app.ts')
    mockGitHubResponsePrGet()

    await run()

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Frontend.md'))
    expect(createCommentMock).not.toHaveBeenCalled()
  })
})

function usingConfigYaml(fixtureName: string): void {
  mockGitHubResponseGetContentOnce(yamlFixtures[fixtureName])
}

function mockGitHubResponseGetContentOnce(content: string): void {
  reposMock.mockResolvedValueOnce(<any>{
    data: {content, encoding: 'utf8'}
  })
}

type FileNameOrWithPatch = string | [string, string]

const patchContaining = (t: string) => `@@ -132,7 +132,7 @@ module Test @@ -1000,7 +1000,7 @@ ${t}`

function mockGitHubResponseChangedFiles(...files: FileNameOrWithPatch[]): void {
  const returnValue = files.map(f => ({
    filename: typeof f === 'string' ? f : f[0],
    patch: typeof f === 'string' ? patchContaining('some changed line') : f[1]
  }))
  paginateMock.mockReturnValue(<any>returnValue)
}

type MockedPrDetails = {
  author?: string
  labels?: string[]
}

function mockGitHubResponsePrGet(details?: MockedPrDetails): void {
  const labels = details?.labels?.map(name => ({id: 'X', name, default: false})) || []

  getPullMock.mockResolvedValue(<any>{
    data: {user: {login: details?.author}, labels}
  })
}
