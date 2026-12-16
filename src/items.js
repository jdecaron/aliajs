import './env.js'

import child_process from 'child_process'
import crypto from 'crypto'
import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import logger from './logger.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const log = logger(__filename)

export const not = ['ALIAJS_DEFAULT_CLOUD', 'ALIAJS_DEFAULT_INSTANCE_TYPE', 'ALIAJS_DEFAULT_LOCATION', 'ALIAJS_DEFAULT_S3_ACCESS_KEY_ID', 'ALIAJS_DEFAULT_S3_URL', 'ALIAJS_DEFAULT_TOP_LEVEL_DOMAIN', 'ALIAJS_KEY_NAME']
export const sauce = []

export const getItem = ({ items, name }) => {
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (item.name === name) {
      if (not.indexOf(name) === -1 && item?.notes !== undefined && sauce.indexOf(item?.notes) === -1) {
        // not === variable list that can be shown, sauce is used by utils.hide()
        sauce.push(item?.notes)
      }
      return item
    }
  }

  throw Error(`getItem: Could not find any item named '${name}'`)
}

export const getNotes = ({ items, name, systemdEscape }) => {
  try {
    const item = getItem({ items, name })
    if (systemdEscape === true) {
      return JSON.stringify(item.notes)
    }
    return item.notes
  } catch (error) {
    throw Error(`getItem: Could not get item.notes from item name '${name}'`)
  }
}

export const getItems = ({ variables }) => {
  let items = []
  if (process.env.ALIAJS_BOOTSTRAP_MODE === undefined) {
    const env = Object.assign({}, process.env, {
      BW_CLIENTID: variables[0],
      BW_CLIENTSECRET: variables[1],
      BW_PASSWORD: variables[2],
    })

    try {
      child_process.execSync('bw logout', { stdio: 'ignore' })
    } catch (error) {
      // Ignoring this error, 'bw logout' is run only to prevent a login attempt
      // below on an already logged in Bitwarden client.
    }

    try {
      child_process.execSync(`bw config server https://sauce-production.${process.env.ALIAJS_DEFAULT_TOP_LEVEL_DOMAIN}`, { env, encoding: 'utf8' })
      child_process.execSync('bw login --apikey', { env, encoding: 'utf8' })
      env.BW_SESSION = child_process.execSync('bw unlock --raw --passwordenv BW_PASSWORD', { env, encoding: 'utf8' })
      child_process.execSync('bw sync', { env, encoding: 'utf8' })
      const result = child_process.execSync('bw list items', { env, encoding: 'utf8' })
      items = JSON.parse(result)
      child_process.execSync('bw logout')
    } catch (error) {
      log.error({ error, channel: 'operations' })
      // Throwing a logout error is higlhy probable ... bw logout
      // when already logged out throws a program error ... logout attempt
      // is desired but not required.
      try { child_process.execSync('bw logout') } catch {}
      throw Error(`getItems: Could not get items for '${variables?.[0]}'`)
    }

    if (items.length === 0) {
      throw Error(`getItems: items.length === 0 for '${variables?.[0]}'`)
    }
  }

  return items
}

export const setItem = ({ items, name, notes }) => {
  items.push({
    name,
    notes
  })
}

export const setItems = ({ index, items: itemsToSet }) => {
  if (process.env.ALIAJS_BOOTSTRAP_MODE === 'bootstrap') {
    for (let i = itemsToSet.length - 1; i >= 0; i--) {
      setItem({ items: itemsToSet, name: itemsToSet[i].name, notes: itemsToSet[i].notes });
    }
  } else {
    const variables = JSON.parse(getNotes({ items: items.operations, name: 'variables' }))[index]
    const env = Object.assign({}, process.env, {
      BW_CLIENTID: variables[0],
      BW_CLIENTSECRET: variables[1],
      BW_PASSWORD: variables[2],
    })

    try {
      child_process.execSync('bw logout', { stdio: 'ignore' })
    } catch (error) {
      // Ignoring this error, 'bw logout' is run only to prevent a login attempt
      // below on an already logged in Bitwarden client.
    }

    let item
    try {
      child_process.execSync(`bw config server https://sauce-production.${process.env.ALIAJS_DEFAULT_TOP_LEVEL_DOMAIN}`, { env, encoding: 'utf8' })
      child_process.execSync('bw login --apikey', { env, encoding: 'utf8' })
      env.BW_SESSION = child_process.execSync('bw unlock --raw --passwordenv BW_PASSWORD', { env, encoding: 'utf8' })
      for (let i = 0; i < itemsToSet.length; i++) {
        item = itemsToSet[i]
        child_process.execSync( `bw edit item ${item.id} ${Buffer.from(JSON.stringify(item)).toString('base64')}`, { env, encoding: 'utf8' })
      }
      child_process.execSync('bw logout')
    } catch (error) {
      const message = `setItems: Could not set items. Current item name '${item?.name}'`
      log.error({ error, message, channel: 'operations' })
      child_process.execSync('bw logout')
      throw Error(message)
    }
  }
}

// 'let' because restore() reassigns this binding; ESM live bindings keep
// importers up to date.
export let items = {}

export const validations = {
  certificates: {},
  development: {},
  operations: {},
}

export function backup({ data }) {
  const key = crypto.createHash('sha512').update(process.env.ALIAJS_VARIABLE_2).digest('hex').substring(0, 32)
  const encryptionIV = crypto.randomBytes(16)
  const cipher = crypto.createCipheriv('aes-256-cbc', key, encryptionIV)
  const final = `${encryptionIV.toString('hex')}:${cipher.update(data, 'utf8', 'hex')}${cipher.final('hex')}`
  fs.writeFileSync(`../.aliajs-sauce-backup-9f6e7ec1`, final)
  fs.writeFileSync(`../.aliajs-sauce-backup-9f6e7ec1-${Date.now()}`, final)
  validate()
}

function restore() {
  const data = fs.readFileSync(`../.aliajs-sauce-backup-9f6e7ec1`).toString('utf8').split(':')
  const key = crypto.createHash('sha512').update(process.env.ALIAJS_VARIABLE_2).digest('hex').substring(0, 32)
  const encryptionIV = Buffer.from(data[0], 'hex')
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, encryptionIV)
  const final = `${decipher.update(data[1], 'hex', 'utf8')}${decipher.final('utf8')}`
  items = JSON.parse(final)
  validate()
}

function validate() {
  for (const name in validations) {
    if (getNotes({ items: items[name], name: 'restore_validation' }) !== process.env.RESTORE_VALIDATION) {
      throw Error(`restore: Validations failed, could not validate 'restore_validation' notes for ${name}`)
    }
  }
}

export function variables() {
  const parsed = dotenv.parse(fs.readFileSync(`${__dirname}/../.env`))
  for (let key in parsed) {
    if (process.env[key] === '') {
      const item = getItem({ items: items.operations, name: key }).notes
      sauce.push(item)
      process.env[key] = item
    }
  }
  const clouds = JSON.parse(process.env.ALIAJS_CLOUD_LIST)
  for (const cloud of clouds) {
    const name = `${cloud}_API_TOKEN`
    process.env[name] = getItem({ items: items.operations, name }).notes
  }
}

try {
  if (process.env.ALIAJS_RESTORE_SAUCE === 'restore') {
    restore()
    items.operations.variables = JSON.parse(getNotes({ items: items.operations, name: 'variables' }))
    variables()
  } else if (process.env.ALIAJS_BOOTSTRAP_MODE === 'bootstrap') {
    items.operations = []
    items.development = []
    items.certificates = []
  } else {
    items.operations = getItems({ variables: [process.env.ALIAJS_VARIABLE_0, process.env.ALIAJS_VARIABLE_1, process.env.ALIAJS_VARIABLE_2] })
    items.operations.variables = JSON.parse(getNotes({ items: items.operations, name: 'variables' }))
    items.development = getItems({ variables: items.operations.variables[1] })
    items.certificates = getItems({ variables: items.operations.variables[2] })
    backup({ data: JSON.stringify(items) })
    variables()
  }
  if (process.env.ALIAJS_SHOW_SAUCE === 'show') {
    console.log(items)
  }
} catch (error) {
  const message = '<!channel> items: Error exporting items'

  log.error({ error, message, syncF2f8844b: true, channel: 'operations' })
  throw Error(message)
  // Uncomment the restore() lines below only in case of a catastrophic event.
  // try {
  //   restore()
  // } catch (error) {
  //   log.error({ error, message: 'Fatal error! Could not get the sauce. Followed by a critical error: Could not restore the sauce. Process will exit in 1600 milliseconds.', channel: 'operations' })
  //   process.exit(1)
  // }
}
