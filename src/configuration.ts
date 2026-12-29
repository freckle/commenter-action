import * as github from '@actions/github'
import * as yaml from 'js-yaml'

import type {Changes} from './changes.js'
import {fetchRepoContent} from './repo-content.js'
import {ConfigurationWhereClause, matches} from './where.js'

type ClientType = ReturnType<typeof github.getOctokit>

type Configuration = {
  body?: string
  'body-file'?: string
  'body-file-name'?: string
  where?: ConfigurationWhereClause
}

type Configurations = Record<string, Configuration | null>

export async function getConfigurations(
  client: ClientType,
  configurationPath: string
): Promise<Configurations> {
  const configurationContent: string = await fetchRepoContent(client, configurationPath)

  const configObject = yaml.load(configurationContent)
  return configObject as Configurations
}

export async function getMatchingComment(
  client: ClientType,
  bodyFilePrefix: string,
  name: string,
  config: Configuration | null,
  changes: Changes
): Promise<string | undefined> {
  // Keep file reads lazy when the rule is already available.
  if (config?.where && !matches(changes, config.where)) return
  if (config?.body) {
    if (!config.where) throw new Error(`Missing where for ${name}`)
    return config.body
  }

  const bodyFileName = config?.['body-file-name'] ?? `${name}.md`
  const bodyFile = config?.['body-file'] ?? `${bodyFilePrefix}${bodyFileName}`
  const content = await fetchRepoContent(client, bodyFile)
  if (config?.where) return content

  const header = /^---[ \t]*\r?\n([\s\S]*?\n)---[ \t]*(?:\r?\n|$)/.exec(content)
  if (!header) {
    throw new Error(`Expected YAML front matter in ${bodyFile}`)
  }
  const rule = yaml.load(header[1], {filename: bodyFile}) as Configuration | null
  if (typeof rule?.where?.path?.matches !== 'string') {
    throw new Error(`Expected where.path.matches in ${bodyFile}`)
  }
  if (!matches(changes, rule.where)) return
  return content.slice(header[0].length).replace(/^\r?\n/, '')
}
