/* ============================================================
   CodeSync — In-Memory Mock Mongoose Client
   ============================================================ */

class MockSchema {
  constructor(definition, options) {
    this.definition = definition;
    this.options = options;
  }
}

class MockModelInstance {
  constructor(model, data) {
    // Hidden model property
    Object.defineProperty(this, "_model", {
      value: model,
      enumerable: false,
      writable: true
    });
    Object.assign(this, data);
  }

  async save() {
    return this._model._saveInstance(this);
  }

  toObject() {
    return { ...this };
  }

  toJSON() {
    return { ...this };
  }
}

class MockQuery {
  constructor(promiseOrValue) {
    this.promise = Promise.resolve(promiseOrValue);
  }

  select(arg) {
    this.promise = this.promise.then(result => {
      if (!result) return null;
      if (Array.isArray(result)) {
        return result.map(item => this._applySelect(item, arg));
      }
      return this._applySelect(result, arg);
    });
    return this;
  }

  _applySelect(item, selectStr) {
    const copy = typeof item.toObject === "function" ? item.toObject() : { ...item };
    if (typeof selectStr === "string") {
      const parts = selectStr.split(" ");
      const excludes = parts.filter(p => p.startsWith("-")).map(p => p.slice(1));
      const includes = parts.filter(p => !p.startsWith("-") && p !== "");
      
      if (excludes.length > 0) {
        excludes.forEach(field => delete copy[field]);
      } else if (includes.length > 0) {
        const selected = {};
        includes.forEach(field => {
          selected[field] = copy[field];
        });
        if (copy._id) selected._id = copy._id;
        return selected;
      }
    }
    return copy;
  }

  then(onFulfilled, onRejected) {
    return this.promise.then(onFulfilled, onRejected);
  }

  catch(onRejected) {
    return this.promise.catch(onRejected);
  }
}

class MockModel {
  constructor(name, schema) {
    this.name = name;
    this.schema = schema;
    this.instances = [];
  }

  _applyDefaults(data) {
    const result = { ...data };
    if (this.schema && this.schema.definition) {
      for (const key in this.schema.definition) {
        if (result[key] === undefined) {
          const field = this.schema.definition[key];
          if (field && typeof field === "object" && "default" in field) {
            if (typeof field.default === "function") {
              result[key] = field.default();
            } else {
              result[key] = field.default;
            }
          }
        }
      }
    }
    return result;
  }

  findOne(query) {
    const match = this._findMatching(query);
    return new MockQuery(match);
  }

  findById(id) {
    const match = this.instances.find(inst => String(inst._id) === String(id)) || null;
    return new MockQuery(match);
  }

  async create(data) {
    const _id = Math.random().toString(36).substring(2, 9) + "_" + Date.now();
    const defaultedData = this._applyDefaults(data);
    const instance = new MockModelInstance(this, { _id, ...defaultedData });
    this.instances.push(instance);
    return instance;
  }

  findOneAndUpdate(query, update, options = {}) {
    let inst = this._findMatching(query);
    if (!inst) {
      if (options.upsert) {
        // Create it
        const _id = Math.random().toString(36).substring(2, 9) + "_" + Date.now();
        const defaultedData = this._applyDefaults({ ...query, ...update });
        inst = new MockModelInstance(this, { _id, ...defaultedData });
        this.instances.push(inst);
        return new MockQuery(inst);
      }
      return new MockQuery(null);
    }

    if (update.$set) {
      Object.assign(inst, update.$set);
    } else {
      // Direct updates or basic properties
      Object.assign(inst, update);
    }
    return new MockQuery(inst);
  }

  find(query) {
    if (!query || Object.keys(query).length === 0) {
      return new MockQuery([...this.instances]);
    }
    const matches = this.instances.filter(inst => {
      return Object.keys(query).every(key => String(inst[key]) === String(query[key]));
    });
    return new MockQuery(matches);
  }

  _saveInstance(instance) {
    const existing = this.instances.find(inst => inst._id === instance._id);
    if (!existing) {
      this.instances.push(instance);
    } else {
      Object.assign(existing, instance);
    }
    return instance;
  }

  _findMatching(query) {
    if (!query || Object.keys(query).length === 0) {
      return this.instances[0] || null;
    }
    if (query.$or && Array.isArray(query.$or)) {
      return this.instances.find(inst => {
        return query.$or.some(subQuery => {
          return Object.keys(subQuery).every(key => {
            const val = inst[key];
            const qVal = subQuery[key];
            return String(val) === String(qVal);
          });
        });
      }) || null;
    }
    return this.instances.find(inst => {
      return Object.keys(query).every(key => String(inst[key]) === String(query[key]));
    }) || null;
  }
}

const mockMongoose = {
  Schema: MockSchema,
  models: {},
  model(name, schema) {
    if (schema) {
      this.models[name] = new MockModel(name, schema);
    }
    if (!this.models[name]) {
      this.models[name] = new MockModel(name, new MockSchema({}));
    }
    return this.models[name];
  },
  async connect(uri) {
    console.log(`🔌 Mock Mongoose connected in-memory to ${uri}`);
    return {
      connection: {
        close: async () => console.log("🔌 Mock Mongoose connection closed")
      }
    };
  },
  connection: {
    close: async () => console.log("🔌 Mock Mongoose connection closed")
  }
};

module.exports = mockMongoose;
