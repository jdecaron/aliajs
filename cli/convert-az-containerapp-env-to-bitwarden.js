import fs from 'fs'

const input = fs.readFileSync(`${process.argv[2]}`).toString('utf8')

const items = JSON.parse(input)

const JSONimport = {
  encrypted: false,
  folders: [],
  items: items.map((item) => {
    return {
      type: 2,
      name: item.name,
      notes: item.value
    }
  }),
}

console.log(JSON.stringify(JSONimport))
